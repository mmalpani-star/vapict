"""Turning period check-ins into time-of-day and hourly signals.

A check-in says "N puffs between A and B". Puffs are spread evenly across the
period, and the period itself counts as *observed* time. Dividing puff density
by observed density gives a rate that is not biased by when the user happens to
check in.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Sequence
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from core.clock import local_naive, minute_of_day

GRID_MINUTES = 5
GRID = np.arange(0, 24 * 60, GRID_MINUTES)  # 288 points
_GRID_RAD = GRID / (24 * 60) * 2 * np.pi
_SAMPLE_MINUTES = 5


def circular_kde(minutes_of_day: np.ndarray, weights: np.ndarray, bandwidth_min: float) -> np.ndarray:
    """Unnormalised von Mises KDE on the 24h circle, evaluated on a 5-minute grid."""
    if len(minutes_of_day) == 0:
        return np.zeros_like(_GRID_RAD)
    sigma = bandwidth_min / (24 * 60) * 2 * np.pi
    kappa = 1.0 / sigma**2
    theta = np.asarray(minutes_of_day, dtype=float) / (24 * 60) * 2 * np.pi
    # exp(kappa*(cos-1)) avoids overflow of exp(kappa*cos)
    k = np.exp(kappa * (np.cos(_GRID_RAD[:, None] - theta[None, :]) - 1.0))
    return (k * np.asarray(weights, dtype=float)[None, :]).sum(axis=1)


def recency_weight(end: datetime, now: datetime, half_life_days: float) -> float:
    age_days = max(0.0, (now - end).total_seconds() / 86400)
    return 0.5 ** (age_days / half_life_days)


def period_samples(points: Sequence, tz: ZoneInfo, now: datetime, half_life_days: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """5-minute samples across every check-in period.

    Returns (minute_of_day, puff_weight, observed_weight); each period's puff
    weights sum to its puffs, observed weights to its length in hours.
    """
    mins, puffs, obs = [], [], []
    for p in points:
        span_min = (p.end - p.start).total_seconds() / 60
        n = max(1, int(span_min // _SAMPLE_MINUTES))
        w = recency_weight(p.end, now, half_life_days)
        start_local = local_naive(p.start, tz)
        for i in range(n):
            t = start_local + timedelta(minutes=(i + 0.5) * span_min / n)
            mins.append(minute_of_day(t))
            puffs.append(w * p.puffs / n)
            obs.append(w * (span_min / 60) / n)
    return np.array(mins), np.array(puffs), np.array(obs)


def hourly_frame(points: Sequence, tz: ZoneInfo, start: datetime, end: datetime) -> pd.DataFrame:
    """Local clock hours in [start, end) with spread puffs and observed fraction (0..1)."""
    lo = pd.Timestamp(local_naive(start, tz)).floor("h")
    hi = pd.Timestamp(local_naive(end, tz)).floor("h")
    idx = pd.date_range(lo, hi, freq="h")
    frame = pd.DataFrame({"puffs": 0.0, "observed": 0.0}, index=idx)
    for p in points:
        a, b = pd.Timestamp(local_naive(p.start, tz)), pd.Timestamp(local_naive(p.end, tz))
        span_h = (b - a).total_seconds() / 3600
        if span_h <= 0:
            continue
        h = a.floor("h")
        while h < b:
            ov = (min(b, h + pd.Timedelta(hours=1)) - max(a, h)).total_seconds() / 3600
            if ov > 0 and h in frame.index:
                frame.at[h, "puffs"] += p.puffs * ov / span_h
                frame.at[h, "observed"] += ov
            h += pd.Timedelta(hours=1)
    frame["observed"] = frame["observed"].clip(upper=1.0)
    return frame


def is_awake(hour: int, wake_minute: int, sleep_minute: int) -> bool:
    m = hour * 60 + 30
    return (m - wake_minute) % 1440 < ((sleep_minute - wake_minute) % 1440 or 1440)
