"""One-time setup per process: tables, reference cohort, lung model, news library.

No user data is generated here; users only ever see what they log themselves.
"""
from __future__ import annotations

import json
import logging
import threading

import joblib
import pandas as pd
from sqlalchemy import insert, text

from core.database import CohortStat, NewsArticle, SessionLocal, init_db
from ml.facade import LUNG_MODEL_PATH, AnalyticsFacade
from ml.lung_impact import train_lung_model
from ml.news_curator import CURATED_ARTICLES, refresh_live_news
from ml.reference_cohort import generate_cohort

log = logging.getLogger("vapict")
_lock = threading.Lock()
_ready = False


def ensure_ready(fetch_news: bool = True) -> None:
    global _ready
    if _ready:
        return
    with _lock:
        if _ready:
            return
        with SessionLocal() as s:
            if s.bind.dialect.name == "postgresql":
                # several serverless instances may cold-start at once: one sets up, the rest wait
                s.execute(text("SELECT pg_advisory_xact_lock(724411)"))
            init_db()
            if s.query(CohortStat).count() == 0:
                s.execute(insert(CohortStat), generate_cohort().to_dict("records"))
                s.commit()
                log.info("reference cohort seeded")
            if not LUNG_MODEL_PATH.exists():
                cohort = pd.read_sql(s.query(CohortStat).statement, s.bind)
                bundle, metrics = train_lung_model(cohort)
                joblib.dump(bundle, LUNG_MODEL_PATH)
                (LUNG_MODEL_PATH.parent / "lung_metrics.json").write_text(json.dumps(metrics, indent=2))
                log.info("lung model trained: %s", metrics)
            existing = {t for (t,) in s.query(NewsArticle.title).all()}
            for art in CURATED_ARTICLES:
                if art["title"] not in existing:
                    s.add(NewsArticle(**art, origin="curated"))
            s.commit()
        AnalyticsFacade.reset_cache()
        if fetch_news:
            threading.Thread(target=_refresh_news, daemon=True).start()
        _ready = True


def _refresh_news() -> None:
    try:
        with SessionLocal() as s:
            if refresh_live_news(s):
                AnalyticsFacade.refresh_news_cache(s)
    except Exception as exc:  # never let news break the app
        log.warning("live news refresh failed: %s", exc)
