"""AnalyticsFacade: the single entry point to Vapict's five engines.

    LungImpactModel         HistGradientBoostingRegressor + ablation attributions
    RelapseWindowDetector   coverage-normalised circular KDE over check-ins
    DepletionForecaster     Poisson HGBR hourly rollout against remaining puffs
    CohortPercentileRanker  ECDF over the reference cohort
    NewsCurator             TF-IDF match between habits and the study library

Routers call ``evaluate`` / ``craving_windows`` / ``news_feed`` and get frozen
Pydantic models back; nothing about models, caches or SQL leaks out.
"""
from __future__ import annotations

import threading
from datetime import timedelta
from typing import Optional

import joblib
import pandas as pd
from sqlalchemy.orm import Session

from core.clock import local_naive, zone
from core.config import MODEL_DIR
from core.database import CohortStat, CravingFeedback
from domain.errors import Conflict
from domain.notification_scheduler import CravingWindowSpec
from domain.taper_engine import TaperService, UsageSnapshot
from ml.cohort_ranker import CohortPercentileRanker
from ml.depletion_forecaster import DepletionForecaster
from ml.lung_impact import LungImpactModel
from ml.news_curator import NewsCurator
from ml.reference_cohort import LUNG_FEATURES
from ml.relapse_windows import RelapseWindowDetector, WindowVerdict
from schemas import Insights, NewsCard, NewsFeed

LUNG_MODEL_PATH = MODEL_DIR / "lung_impact_model.joblib"


class _Engines:
    """Process-wide cache of the trained / corpus-backed engines."""

    _lock = threading.Lock()
    _cache: dict = {}

    @classmethod
    def get(cls, session: Session) -> dict:
        key = LUNG_MODEL_PATH.stat().st_mtime if LUNG_MODEL_PATH.exists() else 0
        with cls._lock:
            if cls._cache.get("key") != key:
                cohort = pd.read_sql(session.query(CohortStat).statement, session.bind)
                medians = {k: float(cohort[k].median()) for k in LUNG_FEATURES}
                cls._cache = {
                    "key": key,
                    "lung": LungImpactModel(joblib.load(LUNG_MODEL_PATH), medians),
                    "ranker": CohortPercentileRanker(cohort["daily_puffs"].to_numpy()),
                    "news": NewsCurator(session),
                }
            return cls._cache

    @classmethod
    def refresh_news(cls, session: Session) -> None:
        with cls._lock:
            if cls._cache:
                cls._cache["news"] = NewsCurator(session)

    @classmethod
    def clear(cls) -> None:
        with cls._lock:
            cls._cache = {}


class AnalyticsFacade:
    def __init__(self, session: Session, taper: TaperService):
        self._session = session
        self._taper = taper

    # ---- public API --------------------------------------------------------
    def evaluate(self, user_id: str) -> Insights:
        snap = self._require_snapshot(user_id)
        eng = _Engines.get(self._session)
        detector = self._detector(snap)
        features = self._habit_features(snap)
        news = eng["news"].pick(features, local_naive(snap.now, zone(snap.tz_name)).date())
        return Insights(
            lung=eng["lung"].predict(
                {"daily_puffs": snap.daily_rate, "nicotine_pct": snap.nicotine_pct, "tenure_years": snap.years_vaping}
            ),
            craving=detector.insight(),
            forecast=DepletionForecaster().forecast(snap, detector.hourly_relative_rate),
            cohort=eng["ranker"].rank(snap.daily_rate),
            news=NewsCard(**news) if news else None,
        )

    def craving_windows(self, user_id: str) -> list[CravingWindowSpec]:
        snap = self._taper.snapshot(user_id)
        return self._detector(snap).specs() if snap else []

    def news_feed(self, user_id: str) -> NewsFeed:
        snap = self._require_snapshot(user_id)
        eng = _Engines.get(self._session)
        feed = eng["news"].feed(self._habit_features(snap), local_naive(snap.now, zone(snap.tz_name)).date())
        return NewsFeed(**feed, corpus_size=len(eng["news"].articles))

    @staticmethod
    def refresh_news_cache(session: Session) -> None:
        _Engines.refresh_news(session)

    @staticmethod
    def reset_cache() -> None:
        _Engines.clear()

    # ---- internals -----------------------------------------------------------
    def _require_snapshot(self, user_id: str) -> UsageSnapshot:
        snap = self._taper.snapshot(user_id)
        if snap is None:
            raise Conflict("Start a vape first to see your insights.")
        return snap

    def _detector(self, snap: UsageSnapshot) -> RelapseWindowDetector:
        rows = self._session.query(CravingFeedback).filter(CravingFeedback.user_id == snap.user_id).all()
        verdicts = [WindowVerdict(r.day, r.start_minute, r.end_minute, r.accurate) for r in rows]
        return RelapseWindowDetector().fit(snap.checkins, snap.tz_name, snap.now, verdicts)

    @staticmethod
    def _habit_features(snap: UsageSnapshot) -> dict:
        tz = zone(snap.tz_name)
        week = [c for c in snap.checkins if c.end > snap.now - timedelta(days=7)]
        total = sum(c.puffs for c in week)
        late = 0.0
        for c in week:
            mid = local_naive(c.start + (c.end - c.start) / 2, tz)
            if mid.hour >= 22 or mid.hour < 3:
                late += c.puffs
        heavy = sum(1 for c in week if c.puffs >= 6 and (c.end - c.start) <= timedelta(minutes=90))
        return {
            "daily_puffs": snap.daily_rate,
            "nicotine_pct": snap.nicotine_pct,
            "tenure_years": snap.years_vaping,
            "late_night_share": late / total if total else 0.0,
            "heavy_checkins_7d": heavy,
            "overusing": snap.pace_status == "overusing",
        }

