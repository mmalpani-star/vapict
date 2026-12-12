"""RelapseWindowDetector: the user's two highest-risk craving windows.

Trained on that one user's check-ins only:

1. Recency-weighted von Mises circular KDE over check-in periods. The puff density
   is divided by the *observed* density (when the user was actually asked), so the
   result is a puffs-per-hour rate by time of day, not a map of when they answer.
2. The smoothing width is picked per user by leave-one-day-out validation: for
   each candidate, every day is predicted from the other days and scored with a
   Poisson log-likelihood of the puffs actually reported. Regular vapers get sharp
   windows; irregular ones get wider, safer ones.
3. A candidate window is kept only if it recurs: on at least half of the days
   Vapict observed that time, the user vaped there faster than their own average.
   One heavy evening is not a habit.
4. The user's own verdicts count too. After a predicted craving time, Vapict asks
   "was this a craving time for you?". Each answer is direct evidence for that day
   and overrides what the check-ins suggested: a window people keep saying "no" to
   stops recurring and is dropped, one they confirm is kept.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Sequence

import numpy as np

from core.clock import fmt_clock, local_naive, minute_of_day, zone
from domain.notification_scheduler import CravingWindowSpec
from ml.timeseries import GRID, GRID_MINUTES, circular_kde, period_samples
from schemas import CravingFeedbackPrompt, CravingInsight, CravingWindowOut


@dataclass(frozen=True)
class WindowVerdict:
    """The user's answer about one predicted craving time on one day."""

    day: date  # local date the window started on
    start_minute: int
    end_minute: int
    accurate: bool


class RelapseWindowDetector:
    MIN_CHECKINS = 8
    MIN_DAYS = 3
    MIN_PUFF_CHECKINS = 4
    MIN_LIFT = 1.15  # a window must be at least 15% above the user's average rate
    MIN_OBSERVED_SHARE = 0.15
    MIN_RECURRENCE = 0.5  # vaped above average there on at least half the observed days
    MIN_SEEN_DAYS = 2
    BANDWIDTHS = (25.0, 40.0, 60.0, 90.0)

    def __init__(self, bandwidth_min: float | None = None, half_life_days: float = 7.0, lookback_days: int = 21):
        self._fixed_bandwidth = bandwidth_min
        self._bandwidth = bandwidth_min or 40.0
        self._half_life = half_life_days
        self._lookback = lookback_days
        self._rate = np.zeros(len(GRID))
        self._known = np.zeros(len(GRID), dtype=bool)
        self._ready = False
        self._progress = 0.0
        self._message = ""
        self._puffs_per_hour = 0.0
        self._now_minute = 0
        self._windows: list[tuple[int, int, int, float, int, int]] = []
        self._n_checkins = 0
        self._n_days = 0
        self._verdicts: list[WindowVerdict] = []
        self._now_local: datetime | None = None

    # ---- fitting -------------------------------------------------------------
    def fit(
        self, points: Sequence, tz_name: str, now: datetime, verdicts: Sequence[WindowVerdict] = ()
    ) -> "RelapseWindowDetector":
        tz = zone(tz_name)
        self._now_local = local_naive(now, tz)
        self._now_minute = int(minute_of_day(self._now_local))
        self._verdicts = [v for v in verdicts if (self._now_local.date() - v.day).days < self._lookback]
        recent = [p for p in points if (now - p.end).days < self._lookback]
        days = {local_naive(p.end, tz).date() for p in recent}
        with_puffs = sum(1 for p in recent if p.puffs > 0)
        self._n_checkins, self._n_days = len(recent), len(days)
        self._progress = round(
            min(1.0, min(len(recent) / self.MIN_CHECKINS, len(days) / self.MIN_DAYS, with_puffs / self.MIN_PUFF_CHECKINS)), 2
        )
        if self._progress < 1.0:
            self._message = (
                f"Still learning: {len(recent)} of {self.MIN_CHECKINS} check-ins, "
                f"over {len(days)} of {self.MIN_DAYS} days."
            )
            return self

        self._bandwidth = self._fixed_bandwidth or self._select_bandwidth(recent, tz, now)
        mins, puff_w, obs_w = period_samples(recent, tz, now, self._half_life)
        puff_d = circular_kde(mins, puff_w, self._bandwidth)
        obs_d = circular_kde(mins, obs_w, self._bandwidth)
        self._known = obs_d >= self.MIN_OBSERVED_SHARE * obs_d.max()
        rate = np.where(self._known, puff_d / np.maximum(obs_d, 1e-9), 0.0)
        mean_rate = float((rate * obs_d).sum() / obs_d.sum()) if obs_d.sum() else 0.0
        self._puffs_per_hour = float(puff_w.sum() / obs_w.sum()) if obs_w.sum() else 0.0
        self._rate = rate / mean_rate if mean_rate > 0 else rate
        candidates = self._find_windows(k=3)
        kept = []
        for lo, hi, peak, lift in candidates:
            hit, seen = self._recurrence(recent, tz, lo * GRID_MINUTES, (hi + 1) * GRID_MINUTES, self._verdicts)
            if seen >= self.MIN_SEEN_DAYS and hit / seen >= self.MIN_RECURRENCE:
                kept.append((lo, hi, peak, lift, hit, seen))
        self._windows = kept[:2]
        self._ready = bool(self._windows)
        self._message = (
            f"Your craving times are ready, learned from {len(recent)} check-ins over {len(days)} days."
            if self._ready
            else "No clear craving times yet: your puffs don't peak at the same time each day. Keep answering."
        )
        return self

    # ---- per-user model selection ---------------------------------------------
    def _select_bandwidth(self, points: Sequence, tz, now: datetime) -> float:
        """Leave-one-day-out Poisson log-likelihood; the best smoothing width for this user."""
        by_day: dict = defaultdict(list)
        for p in points:
            by_day[local_naive(p.end, tz).date()].append(p)
        if len(by_day) < 3:
            return 40.0
        # per-day sample arrays (shared across bandwidths)
        samples = {d: period_samples(ps, tz, now, self._half_life) for d, ps in by_day.items()}
        best, best_ll = 40.0, -np.inf
        for bw in self.BANDWIDTHS:
            puff_k = {d: circular_kde(m, pw, bw) for d, (m, pw, _) in samples.items()}
            obs_k = {d: circular_kde(m, ow, bw) for d, (m, _, ow) in samples.items()}
            puff_tot, obs_tot = sum(puff_k.values()), sum(obs_k.values())
            ll = 0.0
            for d, ps in by_day.items():
                pd_, od_ = puff_tot - puff_k[d], obs_tot - obs_k[d]
                mean = float(pd_.sum() / od_.sum()) if od_.sum() > 0 else 0.0
                rate = np.where(od_ >= self.MIN_OBSERVED_SHARE * od_.max(), pd_ / np.maximum(od_, 1e-9), mean)
                for p in ps:
                    mu = self._expected(rate, p, tz)
                    ll += p.puffs * np.log(max(mu, 1e-6)) - mu
            if ll > best_ll:
                best, best_ll = bw, ll
        return best

    @staticmethod
    def _expected(rate: np.ndarray, p, tz) -> float:
        """Puffs the rate curve predicts for one check-in period."""
        span_min = (p.end - p.start).total_seconds() / 60
        n = max(1, int(span_min // GRID_MINUTES))
        start = local_naive(p.start, tz)
        total = 0.0
        for i in range(n):
            m = minute_of_day(start + timedelta(minutes=(i + 0.5) * span_min / n))
            total += rate[int(m // GRID_MINUTES) % len(rate)] * (span_min / 60) / n
        return total

    @staticmethod
    def _overlaps(v: WindowVerdict, start_min: int, end_min: int) -> bool:
        """Is this answer about (roughly) the same window? At least half of the shorter one overlaps."""
        a_len = (end_min - start_min) % 1440 or 1440
        b_len = (v.end_minute - v.start_minute) % 1440 or 1440
        shift = (v.start_minute - start_min) % 1440
        overlap = 0
        for off in (shift, shift - 1440):  # the answer's window may start before or after this one
            overlap = max(overlap, min(a_len, off + b_len) - max(0, off))
        return overlap >= 0.5 * min(a_len, b_len)

    @classmethod
    def _recurrence(
        cls, points: Sequence, tz, start_min: int, end_min: int, verdicts: Sequence[WindowVerdict] = ()
    ) -> tuple[int, int]:
        """(days the window was a craving time, days the window was observed).

        From check-ins: a day counts as a hit when the user vaped faster than their own
        average in the window. The user's own answers override the check-ins for that day.
        """
        length = end_min - start_min
        obs_h: dict = defaultdict(float)
        puffs: dict = defaultdict(float)
        total_p = total_h = 0.0
        for p in points:
            span_min = (p.end - p.start).total_seconds() / 60
            n = max(1, int(span_min // GRID_MINUTES))
            start = local_naive(p.start, tz)
            total_p += p.puffs
            total_h += span_min / 60
            for i in range(n):
                t = start + timedelta(minutes=(i + 0.5) * span_min / n)
                if (minute_of_day(t) - start_min) % 1440 < length:
                    key = (t - timedelta(minutes=start_min % 1440)).date()  # windows past midnight stay on one day
                    obs_h[key] += (span_min / 60) / n
                    puffs[key] += p.puffs / n
        mean = total_p / total_h if total_h else 0.0
        result = {d: puffs[d] / obs_h[d] > mean for d, h in obs_h.items() if h >= 0.5 * length / 60}
        for v in verdicts:
            if cls._overlaps(v, start_min, end_min):
                result[v.day] = v.accurate
        return sum(result.values()), len(result)

    def _find_windows(self, k: int) -> list[tuple[int, int, int, float]]:
        n = len(self._rate)
        blocked = ~self._known
        found = []
        for _ in range(k):
            masked = np.where(blocked, -np.inf, self._rate)
            peak = int(np.argmax(masked))
            if not np.isfinite(masked[peak]) or masked[peak] < self.MIN_LIFT:
                break
            thresh = 1.0 + 0.5 * (self._rate[peak] - 1.0)
            lo = hi = peak
            max_len, min_len = 150 // GRID_MINUTES, 45 // GRID_MINUTES
            while hi - lo < max_len and self._rate[(lo - 1) % n] > thresh and not blocked[(lo - 1) % n]:
                lo -= 1
            while hi - lo < max_len and self._rate[(hi + 1) % n] > thresh and not blocked[(hi + 1) % n]:
                hi += 1
            while hi - lo < min_len:
                lo, hi = lo - 1, hi + 1
            idx = np.arange(lo, hi + 1) % n
            found.append((lo, hi, peak, float(self._rate[idx][self._known[idx]].mean())))
            guard = 90 // GRID_MINUTES
            blocked[np.arange(lo - guard, hi + guard + 1) % n] = True
        return found

    # ---- outputs -------------------------------------------------------------
    def specs(self) -> list[CravingWindowSpec]:
        return [CravingWindowSpec(s, e) for s, e, *_ in self._rounded()] if self._ready else []

    def insight(self) -> CravingInsight:
        windows = [self._window_out(*w) for w in self._rounded()] if self._ready else []
        windows.sort(key=lambda w: w.start_minute)
        hourly = self._rate.reshape(24, 60 // GRID_MINUTES).mean(axis=1) if self._ready else np.zeros(24)
        return CravingInsight(
            ready=self._ready,
            progress=self._progress,
            checkins_used=self._n_checkins,
            days_used=self._n_days,
            smoothing_minutes=float(self._bandwidth),
            message=self._message,
            windows=windows,
            hourly_profile=[round(float(v), 3) for v in hourly],
            now_minute=self._now_minute,
            feedback_prompt=self._feedback_prompt(),
            feedback_yes=sum(v.accurate for v in self._verdicts),
            feedback_total=len(self._verdicts),
        )

    def _feedback_prompt(self) -> CravingFeedbackPrompt | None:
        """The latest craving time that has started in the last 24 h and isn't answered yet."""
        if not self._ready or self._now_local is None:
            return None
        now = self._now_local
        best = None
        for start, end, *_ in self._rounded():
            length = (end - start) % 1440 or 1440
            for back in (0, 1):
                day = now.date() - timedelta(days=back)
                began = datetime.combine(day, datetime.min.time()) + timedelta(minutes=start)
                if began > now or now - began > timedelta(hours=24):
                    continue
                if any(v.day == day and self._overlaps(v, start, end) for v in self._verdicts):
                    continue
                if best is None or began > best[0]:
                    best = (began, day, start, end, length)
        if best is None:
            return None
        began, day, start, end, length = best
        active = now < began + timedelta(minutes=length)
        return CravingFeedbackPrompt(
            day=day,
            start_minute=start,
            end_minute=end,
            label=f"{fmt_clock(start)} – {fmt_clock(end)}",
            when="now" if active else ("today" if day == now.date() else "yesterday"),
        )

    def _rounded(self) -> list[tuple[int, int, int, float]]:
        out = []
        for lo, hi, peak, lift, hit, seen in self._windows:
            start = round(lo * GRID_MINUTES / 15) * 15 % 1440
            end = round((hi + 1) * GRID_MINUTES / 15) * 15 % 1440
            out.append((start, end, peak * GRID_MINUTES, lift, hit, seen))
        return out

    def _window_out(self, start: int, end: int, peak: int, lift: float, hit: int, seen: int) -> CravingWindowOut:
        length = (end - start) % 1440 or 1440
        into = (self._now_minute - start) % 1440
        active = into < length
        to_start = 0 if active else ((start - self._now_minute) % 1440) * 60
        to_end = (length - into) * 60 if active else to_start + length * 60
        return CravingWindowOut(
            start_minute=start,
            end_minute=end,
            start_label=fmt_clock(start),
            end_label=fmt_clock(end),
            label=f"{fmt_clock(start)} – {fmt_clock(end)}",
            peak_label=fmt_clock(peak),
            lift=round(lift, 2),
            status="active" if active else "upcoming",
            seconds_to_start=int(to_start),
            seconds_to_end=int(to_end),
            avg_puffs_in_window=round(self._puffs_per_hour * lift * length / 60, 1),
            hit_days=hit,
            seen_days=seen,
            confirmed=sum(1 for v in self._verdicts if v.accurate and self._overlaps(v, start, end)),
            denied=sum(1 for v in self._verdicts if not v.accurate and self._overlaps(v, start, end)),
        )

    @property
    def hourly_relative_rate(self) -> np.ndarray | None:
        """Relative puff rate per clock hour (1.0 = average), or None while learning."""
        return self._rate.reshape(24, 60 // GRID_MINUTES).mean(axis=1) if self._ready else None
