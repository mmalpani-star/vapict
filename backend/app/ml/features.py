"""Feature engineering shared by train.py and inference.py (no train/serve skew)."""
from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Sequence

import numpy as np
import pandas as pd

# --------------------------------------------------------------------------- #
# Lung impact model features
# --------------------------------------------------------------------------- #
LUNG_FEATURES = [
    "daily_puffs",
    "avg_puff_duration_ms",
    "coil_wattage",
    "nicotine_strength_pct",
    "tenure_days",
]

LONG_DRAW_MS = 3200


# --------------------------------------------------------------------------- #
# Circular KDE (von Mises kernel) over time-of-day
# --------------------------------------------------------------------------- #
GRID_MINUTES = 5
GRID = np.arange(0, 24 * 60, GRID_MINUTES)  # 288 points
_GRID_RAD = GRID / (24 * 60) * 2 * np.pi


def circular_kde(minutes_of_day: np.ndarray, weights: np.ndarray | None = None, bandwidth_min: float = 30.0) -> np.ndarray:
    """Von Mises KDE on the 24h circle evaluated on a 5-minute grid.

    Returned density is normalised so that its mean over the day == 1.0, so a
    value of 3.0 means "3x your average puff rate at this time of day".
    """
    if len(minutes_of_day) == 0:
        return np.ones_like(_GRID_RAD)
    sigma = bandwidth_min / (24 * 60) * 2 * np.pi
    kappa = 1.0 / sigma**2
    theta = np.asarray(minutes_of_day, dtype=float) / (24 * 60) * 2 * np.pi
    w = np.ones_like(theta) if weights is None else np.asarray(weights, dtype=float)
    # exp(kappa*(cos-1)) avoids overflow of exp(kappa*cos)
    k = np.exp(kappa * (np.cos(_GRID_RAD[:, None] - theta[None, :]) - 1.0))
    dens = (k * w[None, :]).sum(axis=1)
    return dens / dens.mean()


def density_by_hour(density: np.ndarray) -> np.ndarray:
    per_hour = 60 // GRID_MINUTES
    return density.reshape(24, per_hour).mean(axis=1)


# --------------------------------------------------------------------------- #
# Hourly puff-count forecasting features (DepletionForecaster)
# --------------------------------------------------------------------------- #
HOURLY_FEATURES = [
    "hour_sin",
    "hour_cos",
    "is_weekend",
    "lag_1",
    "lag_2",
    "lag_3",
    "lag_24",
    "same_hour_mean_7d",
    "relapse_density",
]


def hourly_counts(times: Sequence[datetime], start: datetime, end: datetime) -> pd.Series:
    """Puff counts per clock hour in [floor(start), floor(end))."""
    idx = pd.date_range(pd.Timestamp(start).floor("h"), pd.Timestamp(end).floor("h"), freq="h", inclusive="left")
    if len(times) == 0:
        return pd.Series(0.0, index=idx)
    s = pd.Series(1.0, index=pd.DatetimeIndex(times).floor("h"))
    return s.groupby(level=0).sum().reindex(idx, fill_value=0.0)


def feature_row(ts: datetime, history: Sequence[float], hourly_density: np.ndarray) -> list[float]:
    """Features for the hour starting at `ts`, given counts for the preceding hours.

    `history[-1]` is the count for the hour immediately before `ts`.
    """
    h = ts.hour
    n = len(history)

    def lag(k: int) -> float:
        return float(history[n - k]) if n >= k else float("nan")

    same = [history[n - 24 * d] for d in range(1, 8) if n >= 24 * d]
    return [
        math.sin(2 * math.pi * h / 24),
        math.cos(2 * math.pi * h / 24),
        1.0 if ts.weekday() >= 5 else 0.0,
        lag(1),
        lag(2),
        lag(3),
        lag(24),
        float(np.mean(same)) if same else float("nan"),
        float(hourly_density[h]),
    ]


def build_hourly_frame(counts: pd.Series, hourly_density: np.ndarray, min_history: int = 24) -> tuple[np.ndarray, np.ndarray, list[datetime]]:
    values = counts.to_numpy()
    X, y, ts = [], [], []
    for i in range(min_history, len(values)):
        t = counts.index[i].to_pydatetime()
        X.append(feature_row(t, values[:i], hourly_density))
        y.append(values[i])
        ts.append(t)
    return np.array(X, dtype=float), np.array(y, dtype=float), ts


def recency_weights(times: Sequence[datetime], now: datetime, half_life_days: float = 7.0) -> np.ndarray:
    age_days = np.array([(now - t).total_seconds() / 86400 for t in times])
    return np.power(0.5, np.clip(age_days, 0, None) / half_life_days)


def floor_hour(t: datetime) -> datetime:
    return t.replace(minute=0, second=0, microsecond=0)


def hours_between(a: datetime, b: datetime) -> float:
    return (b - a) / timedelta(hours=1)
