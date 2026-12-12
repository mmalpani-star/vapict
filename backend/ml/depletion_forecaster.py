"""DepletionForecaster: when will this vape be empty?

With enough observed hours, a Poisson HistGradientBoostingRegressor learns the
user's puffs per hour from time of day, weekday/weekend, waking hours and the
craving-window rate, weighted by how much of each hour was observed. The model
is then rolled forward hour by hour against the remaining puffs. Before that, it
falls back to the user's average pace spread across waking hours.
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

from core.clock import iso_local, local_naive, to_utc_naive, zone
from domain.taper_engine import UsageSnapshot
from ml.timeseries import hourly_frame, is_awake
from schemas import ForecastInsight


class DepletionForecaster:
    MIN_OBSERVED_HOURS = 24
    MIN_DAYS = 2
    LOOKBACK_DAYS = 21
    HORIZON_DAYS = 60

    def forecast(self, snap: UsageSnapshot, relative_rate: np.ndarray | None) -> ForecastInsight:
        tz = zone(snap.tz_name)
        rel = relative_rate if relative_rate is not None else np.ones(24)
        hourly_rate = self._predictor(snap, rel)

        now_local = local_naive(snap.now, tz)
        t = pd.Timestamp(now_local).floor("h")
        remaining = snap.remaining_puffs
        frac_left = 1 - (now_local - t.to_pydatetime()).total_seconds() / 3600
        next_24h: list[float] = []
        empty_local = None
        horizon = int(self.HORIZON_DAYS * 24)
        for k in range(horizon):
            rate = hourly_rate(t)
            use = rate * (frac_left if k == 0 else 1.0)
            if k < 24:
                next_24h.append(round(use, 2))
            if empty_local is None and use >= remaining and use > 0:
                seg_start = now_local if k == 0 else t.to_pydatetime()
                seg_len = frac_left if k == 0 else 1.0
                empty_local = seg_start + timedelta(hours=seg_len * remaining / use)
            remaining -= use
            if empty_local is not None and k >= 23:
                break
            t += pd.Timedelta(hours=1)

        capped = empty_local is None
        if capped:
            empty_local = now_local + timedelta(days=self.HORIZON_DAYS)
        empty_utc = to_utc_naive(empty_local.replace(tzinfo=tz))
        hours_left = max(0.0, (empty_utc - snap.now).total_seconds() / 3600)
        days_vs_target = (empty_utc - snap.target_end_at).total_seconds() / 86400
        return ForecastInsight(
            method=self._method,
            empty_at=iso_local(empty_utc, tz),
            hours_left=round(hours_left, 1),
            days_left=round(hours_left / 24, 2),
            flat_days_left=round(snap.remaining_puffs / snap.daily_rate, 2) if snap.daily_rate > 0 else 999.0,
            target_end_at=iso_local(snap.target_end_at, tz),
            on_track=days_vs_target >= -0.25,
            days_vs_target=round(days_vs_target, 2),
            next_24h=next_24h,
            start_hour=int(now_local.hour),
            horizon_capped=capped,
        )

    # ---- model -----------------------------------------------------------------
    def _predictor(self, snap: UsageSnapshot, rel: np.ndarray):
        tz = zone(snap.tz_name)
        start = max(snap.device_started_at, snap.now - timedelta(days=self.LOOKBACK_DAYS))
        frame = hourly_frame(snap.checkins, tz, start, snap.now)
        observed = frame[frame["observed"] >= 0.25]
        days = observed.index.normalize().nunique() if len(observed) else 0

        if observed["observed"].sum() >= self.MIN_OBSERVED_HOURS and days >= self.MIN_DAYS:
            X = np.array([self._features(ts, snap, rel) for ts in observed.index])
            y = (observed["puffs"] / observed["observed"]).to_numpy()
            model = HistGradientBoostingRegressor(
                loss="poisson", max_iter=120, learning_rate=0.05, max_leaf_nodes=7, min_samples_leaf=8,
                l2_regularization=1.0, random_state=0,
            ).fit(X, y, sample_weight=observed["observed"].to_numpy())
            self._method = "learned"
            cache: dict[tuple[int, bool], float] = {}

            def learned(ts: pd.Timestamp) -> float:
                key = (ts.hour, ts.weekday() >= 5)
                if key not in cache:
                    cache[key] = max(0.0, float(model.predict([self._features(ts, snap, rel)])[0]))
                return cache[key]

            return learned

        self._method = "average"
        awake = np.array([is_awake(h, snap.wake_minute, snap.sleep_minute) for h in range(24)], dtype=float)
        shape = awake * np.maximum(rel, 0.05)
        shape = shape / shape.sum() * awake.sum() if shape.sum() else awake
        return lambda ts: snap.hourly_rate * float(shape[ts.hour])

    @staticmethod
    def _features(ts: pd.Timestamp, snap: UsageSnapshot, rel: np.ndarray) -> list[float]:
        h = ts.hour
        return [
            math.sin(2 * math.pi * h / 24),
            math.cos(2 * math.pi * h / 24),
            1.0 if ts.weekday() >= 5 else 0.0,
            1.0 if is_awake(h, snap.wake_minute, snap.sleep_minute) else 0.0,
            float(rel[h]),
        ]
