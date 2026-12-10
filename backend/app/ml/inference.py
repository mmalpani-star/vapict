"""Online inference: runs the 4 ML/statistical engines + NewsCurator and
assembles the dashboard payload.

Engines
-------
LungImpactModel         GBM regression + single-feature ablation attributions
RelapseWindowDetector   recency-weighted von Mises circular KDE -> top-2 windows
DepletionForecaster     Poisson GBM hourly puff rollout x personalised per-puff
                        drain regression -> battery / e-liquid run-out time
CohortPercentileRanker  ECDF over the 10k reference cohort
"""
from __future__ import annotations

import math
import threading
from dataclasses import dataclass
from datetime import date, datetime, timedelta

import joblib
import numpy as np
from sqlalchemy.orm import Session

from app.ble_simulator import SERVICE_UUID, mv_to_soc, puff_battery_pct, puff_liquid_pct
from app.database import BlePacket, CohortStat, User
from app.ml.features import (
    GRID,
    GRID_MINUTES,
    LONG_DRAW_MS,
    LUNG_FEATURES,
    circular_kde,
    density_by_hour,
    feature_row,
    floor_hour,
    hourly_counts,
    recency_weights,
)
from app.ml.news_curator import NewsCurator
from app.ml.train import FORECASTER_PATH, LUNG_MODEL_PATH

DISCLAIMER = "Modeled population-level estimate, not a medical diagnosis."


# --------------------------------------------------------------------------- #
# helpers
# --------------------------------------------------------------------------- #
def fmt_clock(minute_of_day: float) -> str:
    m = int(round(minute_of_day)) % 1440
    h, mm = divmod(m, 60)
    suffix = "AM" if h < 12 else "PM"
    h12 = h % 12 or 12
    return f"{h12}:{mm:02d} {suffix}"


def fmt_duration(seconds: float) -> str:
    seconds = max(0, int(seconds))
    h, rem = divmod(seconds, 3600)
    m = rem // 60
    if h >= 48:
        return f"~{h // 24}d {h % 24}h"
    return f"~{h}h {m:02d}m"


def fmt_when(ts: datetime, now: datetime) -> str:
    clock = fmt_clock(ts.hour * 60 + ts.minute)
    delta_days = (ts.date() - now.date()).days
    if delta_days == 0:
        return f"Today {clock}"
    if delta_days == 1:
        return f"Tomorrow {clock}"
    return f"{ts.strftime('%a')} {clock}"


@dataclass
class Puff:
    ts: datetime
    dur: int
    watt: float
    mv: int
    liquid: float
    nic: float


def sim_now(user: User) -> datetime:
    return datetime.now() + timedelta(seconds=user.sim_offset_s or 0.0)


def load_puffs(session: Session, user_id: int, now: datetime, days: int = 30) -> list[Puff]:
    rows = (
        session.query(
            BlePacket.timestamp,
            BlePacket.puff_duration_ms,
            BlePacket.coil_wattage,
            BlePacket.battery_voltage_mv,
            BlePacket.e_liquid_remaining_pct,
            BlePacket.nicotine_strength_pct,
        )
        .filter(
            BlePacket.user_id == user_id,
            BlePacket.kind == "puff",
            BlePacket.timestamp > now - timedelta(days=days),
            BlePacket.timestamp <= now,
        )
        .order_by(BlePacket.timestamp)
        .all()
    )
    return [Puff(*r) for r in rows]


def sessions_of(puffs: list[Puff], gap_s: float = 90) -> list[list[Puff]]:
    out: list[list[Puff]] = []
    for p in puffs:
        if out and (p.ts - out[-1][-1].ts).total_seconds() <= gap_s:
            out[-1].append(p)
        else:
            out.append([p])
    return out


def compute_features(puffs: list[Puff], now: datetime, tenure_days: int, last_packet: BlePacket | None) -> dict:
    last24 = [p for p in puffs if p.ts > now - timedelta(hours=24)]
    last7 = [p for p in puffs if p.ts > now - timedelta(days=7)] or last24
    daily_7d = len(last7) / 7.0
    # Recency-weighted daily puffs: reacts to today's behaviour, anchored by the week.
    daily_puffs = 0.5 * len(last24) + 0.5 * daily_7d
    durs = np.array([p.dur for p in last7]) if last7 else np.array([0.0])
    long_share = float((durs > LONG_DRAW_MS).mean()) if last7 else 0.0
    late = [p for p in last7 if p.ts.hour >= 22 or p.ts.hour < 3]
    binges = [s for s in sessions_of(last24) if len(s) >= 10]
    watt = last_packet.coil_wattage if last_packet else (last7[-1].watt if last7 else 12.0)
    nic = last_packet.nicotine_strength_pct if last_packet else (last7[-1].nic if last7 else 5.0)
    return {
        "daily_puffs": float(daily_puffs),
        "puffs_last_24h": len(last24),
        "puffs_7d_avg": round(daily_7d, 1),
        "avg_puff_duration_ms": float(durs.mean()),
        "long_draw_share": long_share,
        "long_draws_per_day": daily_puffs * long_share,
        "coil_wattage": float(watt),
        "nicotine_strength_pct": float(nic),
        "tenure_days": float(tenure_days),
        "late_night_share": len(late) / max(1, len(last7)),
        "binge_sessions_24h": len(binges),
    }


# --------------------------------------------------------------------------- #
# 1. Lung impact
# --------------------------------------------------------------------------- #
class LungImpactModel:
    def __init__(self, bundle: dict, cohort_medians: dict):
        self.model = bundle["model"]
        self.features = bundle["features"]
        self.medians = cohort_medians

    def _vec(self, f: dict) -> np.ndarray:
        return np.array([[f[k] for k in self.features]], dtype=float)

    def predict(self, f: dict) -> dict:
        x = self._vec(f)
        base = float(np.clip(self.model.predict(x)[0], 0, 40))
        # Single-feature ablation: how much of the loss disappears if this one
        # habit were at the cohort median? (local, model-agnostic attribution)
        X_ab = np.repeat(x, len(self.features), axis=0)
        for i, k in enumerate(self.features):
            X_ab[i, i] = self.medians[k]
        ablated = self.model.predict(X_ab)
        contrib = {k: base - float(a) for k, a in zip(self.features, ablated)}

        ranked = sorted(contrib.items(), key=lambda kv: -kv[1])
        drivers = [k for k, v in ranked if v > 0.05][:2] or [ranked[0][0]]
        phrases = [self._phrase(k, f) for k in drivers]
        reason = "Driven by " + " + ".join(phrases)
        if "nicotine_strength_pct" not in drivers and f["nicotine_strength_pct"] >= 3:
            reason += f" at {f['nicotine_strength_pct']:g}% nicotine salt"

        total = sum(max(v, 0) for v in contrib.values()) or 1.0
        return {
            "loss_pct": round(base, 1),
            "headline": f"-{base:.1f}% Lung Efficiency",
            "reason": reason,
            "drivers": [
                {
                    "feature": k,
                    "label": self._label(k),
                    "value": self._value(k, f),
                    "contribution_pct": round(v, 2),
                    "share": round(max(v, 0) / total, 3),
                }
                for k, v in ranked
            ],
            "cohort_median_loss_pct": round(float(self.model.predict(self._vec(self.medians))[0]), 1),
            "disclaimer": DISCLAIMER,
        }

    def _phrase(self, k: str, f: dict) -> str:
        if k == "daily_puffs":
            return f"{f['daily_puffs']:.0f} puffs/day ({f['daily_puffs'] / self.medians['daily_puffs']:.1f}x typical)"
        if k == "avg_puff_duration_ms":
            return f"{f['long_draws_per_day']:.0f} long draws/day (>{LONG_DRAW_MS / 1000:.1f}s)"
        if k == "coil_wattage":
            return f"{f['coil_wattage']:g}W coil heat"
        if k == "nicotine_strength_pct":
            return f"{f['nicotine_strength_pct']:g}% nicotine salt"
        return f"{f['tenure_days'] / 365:.1f} yrs of daily use"

    @staticmethod
    def _label(k: str) -> str:
        return {
            "daily_puffs": "Puffs / day",
            "avg_puff_duration_ms": "Draw length",
            "coil_wattage": "Coil power",
            "nicotine_strength_pct": "Nicotine",
            "tenure_days": "Years vaping",
        }[k]

    @staticmethod
    def _value(k: str, f: dict) -> str:
        return {
            "daily_puffs": f"{f['daily_puffs']:.0f}",
            "avg_puff_duration_ms": f"{f['avg_puff_duration_ms'] / 1000:.1f}s",
            "coil_wattage": f"{f['coil_wattage']:g}W",
            "nicotine_strength_pct": f"{f['nicotine_strength_pct']:g}%",
            "tenure_days": f"{f['tenure_days'] / 365:.1f}y",
        }[k]


# --------------------------------------------------------------------------- #
# 2. Relapse / craving windows
# --------------------------------------------------------------------------- #
class RelapseWindowDetector:
    """Recency-weighted circular KDE of puff time-of-day; binge sessions count extra."""

    def __init__(self, lookback_days: int = 21, half_life_days: float = 7.0, bandwidth_min: float = 30.0):
        self.lookback_days = lookback_days
        self.half_life_days = half_life_days
        self.bandwidth_min = bandwidth_min
        self.density = np.ones(len(GRID))
        self.puffs: list[Puff] = []

    def fit(self, puffs: list[Puff], now: datetime) -> "RelapseWindowDetector":
        self.puffs = [p for p in puffs if p.ts > now - timedelta(days=self.lookback_days)]
        if not self.puffs:
            return self
        w = recency_weights([p.ts for p in self.puffs], now, self.half_life_days)
        # Up-weight puffs that belong to long sessions (craving bursts).
        sess_w = []
        for s in sessions_of(self.puffs):
            sess_w.extend([1.0 + min(1.0, (len(s) - 1) / 10)] * len(s))
        mins = np.array([p.ts.hour * 60 + p.ts.minute + p.ts.second / 60 for p in self.puffs])
        self.density = circular_kde(mins, w * np.array(sess_w), self.bandwidth_min)
        self.now = now
        return self

    @property
    def hourly(self) -> np.ndarray:
        return density_by_hour(self.density)

    def _expand(self, peak: int, thresh: float, blocked: np.ndarray) -> tuple[int, int]:
        n = len(self.density)
        lo = hi = peak
        max_len = 150 // GRID_MINUTES  # 2.5h cap
        while (hi - lo) < max_len and self.density[(lo - 1) % n] > thresh and not blocked[(lo - 1) % n]:
            lo -= 1
        while (hi - lo) < max_len and self.density[(hi + 1) % n] > thresh and not blocked[(hi + 1) % n]:
            hi += 1
        min_len = 45 // GRID_MINUTES  # at least 45 min
        while (hi - lo) < min_len:
            lo, hi = lo - 1, hi + 1
        return lo, hi

    def windows(self, now: datetime, k: int = 2) -> list[dict]:
        n = len(self.density)
        dens = self.density.copy()
        baseline = float(np.median(dens))
        blocked = np.zeros(n, dtype=bool)
        found = []
        for _ in range(k):
            masked = np.where(blocked, -np.inf, dens)
            peak = int(np.argmax(masked))
            thresh = baseline + 0.5 * (dens[peak] - baseline)
            lo, hi = self._expand(peak, thresh, blocked)
            idx = np.arange(lo, hi + 1) % n
            found.append((lo, hi, peak, float(dens[idx].mean())))
            # block the window plus a 90-minute guard band either side
            guard = 90 // GRID_MINUTES
            blocked[np.arange(lo - guard, hi + guard + 1) % n] = True

        now_min = now.hour * 60 + now.minute + now.second / 60
        out = []
        for lo, hi, peak, lift in found:
            start = round(lo * GRID_MINUTES / 15) * 15 % 1440
            end = round((hi + 1) * GRID_MINUTES / 15) * 15 % 1440
            length = (end - start) % 1440 or 1440
            into = (now_min - start) % 1440
            active = into < length
            to_start = 0.0 if active else ((start - now_min) % 1440) * 60
            to_end = (length - into) * 60 if active else to_start + length * 60
            out.append(
                {
                    "start_minute": start,
                    "end_minute": end,
                    "start_label": fmt_clock(start),
                    "end_label": fmt_clock(end),
                    "label": f"{fmt_clock(start)} – {fmt_clock(end)}",
                    "peak_label": fmt_clock(peak * GRID_MINUTES),
                    "lift": round(lift, 2),
                    "status": "active" if active else "upcoming",
                    "seconds_to_start": round(to_start),
                    "seconds_to_end": round(to_end),
                    "avg_puffs_in_window": round(self._avg_puffs(start, length, now), 1),
                }
            )
        out.sort(key=lambda w: w["start_minute"])
        return out

    def _avg_puffs(self, start: int, length: int, now: datetime, days: int = 7) -> float:
        recent = [p for p in self.puffs if p.ts > now - timedelta(days=days)]
        c = sum(1 for p in recent if ((p.ts.hour * 60 + p.ts.minute) - start) % 1440 < length)
        return c / days


# --------------------------------------------------------------------------- #
# 3. Depletion forecaster
# --------------------------------------------------------------------------- #
class DepletionForecaster:
    HORIZON_H = 120

    def __init__(self, bundle: dict):
        self.model = bundle["model"]

    @staticmethod
    def drain_coefficients(puffs: list[Puff]) -> dict:
        """Personalised drain regression (through origin) on consecutive packets:
        Δbattery% ~ β_b · (W·s),  Δliquid% ~ β_l · (W·s). Falls back to physics."""
        xb, yb, yl = [], [], []
        for a, b in zip(puffs[:-1], puffs[1:]):
            dsoc = mv_to_soc(a.mv) - mv_to_soc(b.mv)
            dliq = a.liquid - b.liquid
            if dsoc < -1 or dliq < -1:  # recharge / pod swap in between
                continue
            xb.append(b.watt * b.dur / 1000.0)
            yb.append(dsoc)
            yl.append(dliq)
        phys_b = puff_battery_pct(1.0, 1000)
        phys_l = puff_liquid_pct(1.0, 1000)
        if len(xb) < 30:
            return {"battery": phys_b, "liquid": phys_l, "n": len(xb), "fitted": False}
        x = np.array(xb)
        beta_b = float(np.dot(x, yb) / np.dot(x, x))
        beta_l = float(np.dot(x, yl) / np.dot(x, x))
        return {
            "battery": beta_b if beta_b > 0 else phys_b,
            "liquid": beta_l if beta_l > 0 else phys_l,
            "n": len(xb),
            "fitted": True,
        }

    @staticmethod
    def energy_by_hour(puffs: list[Puff]) -> np.ndarray:
        """Mean W·s per puff at each hour of day – relapse hours have longer draws."""
        e = np.array([p.watt * p.dur / 1000.0 for p in puffs]) if puffs else np.array([40.0])
        hours = np.array([p.ts.hour for p in puffs]) if puffs else np.array([0])
        overall = float(e.mean())
        out = np.full(24, overall)
        for h in range(24):
            m = hours == h
            if m.sum() >= 15:
                out[h] = float(e[m].mean())
        return out

    def forecast(self, puffs: list[Puff], battery_pct: float, liquid_pct: float, now: datetime, hourly_density: np.ndarray) -> dict:
        recent = [p for p in puffs if p.ts > now - timedelta(days=14)]
        coef = self.drain_coefficients(recent)
        energy = self.energy_by_hour(recent)

        hist_start = floor_hour(now) - timedelta(days=8)
        times = [p.ts for p in puffs if p.ts >= hist_start]
        counts = hourly_counts(times, hist_start, now)  # complete hours only
        hist = list(counts.to_numpy())
        cur_hour = floor_hour(now)
        c_now = sum(1 for t in times if t >= cur_hour)
        frac = (now - cur_hour) / timedelta(hours=1)

        batt, liq = battery_pct, liquid_pct
        batt_out = liq_out = None
        curve = []
        t = cur_hour
        for k in range(self.HORIZON_H):
            yhat = max(0.0, float(self.model.predict([feature_row(t, hist, hourly_density)])[0]))
            if k == 0:
                expected = yhat * (1 - frac)
                seg_start, seg_len_h = now, 1 - frac
                hist.append(c_now + expected)
            else:
                expected = yhat
                seg_start, seg_len_h = t, 1.0
                hist.append(yhat)
            curve.append({"hour": t.isoformat(), "puffs": round(expected if k else yhat, 2)})
            per_puff_e = energy[t.hour]
            db = expected * per_puff_e * coef["battery"]
            dl = expected * per_puff_e * coef["liquid"]
            if batt_out is None and db >= batt and db > 0:
                batt_out = seg_start + timedelta(hours=seg_len_h * batt / db)
            if liq_out is None and dl >= liq and dl > 0:
                liq_out = seg_start + timedelta(hours=seg_len_h * liq / dl)
            batt -= db
            liq -= dl
            if batt_out and liq_out:
                break
            t += timedelta(hours=1)

        horizon_end = cur_hour + timedelta(hours=self.HORIZON_H)
        b_at = batt_out or horizon_end
        l_at = liq_out or horizon_end
        limiting = "battery" if b_at <= l_at else "e_liquid"
        at = min(b_at, l_at)

        # Naive constant-rate baseline: last-24h average rate, no time-of-day shape.
        last24 = [p for p in puffs if p.ts > now - timedelta(hours=24)]
        mean_e = float(np.mean([p.watt * p.dur / 1000 for p in last24])) if last24 else float(energy.mean())
        rate_h = max(len(last24) / 24.0, 0.1)
        naive_h = min(battery_pct / (rate_h * mean_e * coef["battery"]), liquid_pct / (rate_h * mean_e * coef["liquid"]))

        per_puff_b = float(energy.mean() * coef["battery"])
        per_puff_l = float(energy.mean() * coef["liquid"])
        remaining = max(0.0, (at - now).total_seconds())
        depleted = battery_pct <= 0.5 or liquid_pct <= 0.5
        return {
            "remaining_seconds": 0 if depleted else round(remaining),
            "remaining_label": "Depleted" if depleted else (fmt_duration(remaining) + ("+" if at >= horizon_end else "")),
            "depletion_at": at.isoformat(timespec="minutes"),
            "depletion_label": "Charge / swap pod now" if depleted else fmt_when(at, now),
            "limiting_factor": limiting,
            "battery": {
                "pct": round(battery_pct, 1),
                "runout_at": b_at.isoformat(timespec="minutes"),
                "remaining_seconds": round(max(0.0, (b_at - now).total_seconds())),
                "puffs_left": int(battery_pct / per_puff_b) if per_puff_b > 0 else None,
            },
            "e_liquid": {
                "pct": round(liquid_pct, 1),
                "runout_at": l_at.isoformat(timespec="minutes"),
                "remaining_seconds": round(max(0.0, (l_at - now).total_seconds())),
                "puffs_left": int(liquid_pct / per_puff_l) if per_puff_l > 0 else None,
            },
            "naive_remaining_seconds": round(naive_h * 3600),
            "naive_label": fmt_duration(naive_h * 3600),
            "forecast_next_24h": [c["puffs"] for c in curve[:24]],
            "forecast_start_hour": cur_hour.hour,
            "drain_model": {
                "battery_pct_per_joule": round(coef["battery"], 6),
                "liquid_pct_per_joule": round(coef["liquid"], 6),
                "fitted_pairs": coef["n"],
                "personalised": coef["fitted"],
            },
        }


# --------------------------------------------------------------------------- #
# 4. Cohort percentile
# --------------------------------------------------------------------------- #
class CohortPercentileRanker:
    def __init__(self, daily_puffs: np.ndarray):
        self.values = np.sort(np.asarray(daily_puffs, dtype=float))
        self.n = len(self.values)
        self.p90 = float(np.quantile(self.values, 0.9))
        self.median = float(np.median(self.values))
        self.edges = np.geomspace(5, 900, 33)
        hist, _ = np.histogram(np.clip(self.values, 5, 899), bins=self.edges)
        self.hist = (hist / hist.max()).round(3).tolist()

    def rank(self, daily_puffs: float) -> dict:
        ecdf = float(np.searchsorted(self.values, daily_puffs, side="right") / self.n)
        top = max(0.1, round((1 - ecdf) * 100, 1))
        in_top10 = daily_puffs > self.p90
        gap = math.ceil(abs(daily_puffs - self.p90))
        # top > 50 means most of the cohort vapes more than this user
        headline = f"Top {top:g}% of heaviest users" if top <= 50 else f"Lighter than {round(top):g}% of users"
        unit = "puff/day" if gap == 1 else "puffs/day"
        sub = f"Cut {gap} {unit} to leave the top 10%" if in_top10 else f"{gap} {unit} below the top-10% line"
        user_bin = int(np.clip(np.searchsorted(self.edges, daily_puffs) - 1, 0, len(self.hist) - 1))
        return {
            "top_pct": top,
            "percentile": round(ecdf * 100, 1),
            "daily_puffs": round(daily_puffs, 1),
            "cohort_size": self.n,
            "cohort_median": round(self.median, 1),
            "p90_threshold": round(self.p90, 1),
            "in_top_10": in_top10,
            "puffs_to_exit_top10": gap if in_top10 else 0,
            "headline": headline,
            "subline": sub,
            "histogram": self.hist,
            "user_bin": user_bin,
        }


# --------------------------------------------------------------------------- #
# Engine registry (cached; reloaded when model files change)
# --------------------------------------------------------------------------- #
class Engines:
    _lock = threading.Lock()
    _cache: dict = {}

    @classmethod
    def get(cls, session: Session) -> dict:
        key = (
            LUNG_MODEL_PATH.stat().st_mtime if LUNG_MODEL_PATH.exists() else 0,
            FORECASTER_PATH.stat().st_mtime if FORECASTER_PATH.exists() else 0,
        )
        with cls._lock:
            if cls._cache.get("key") != key:
                import pandas as pd

                cohort = pd.read_sql(session.query(CohortStat).statement, session.bind)
                medians = {k: float(cohort[k].median()) for k in LUNG_FEATURES}
                cls._cache = {
                    "key": key,
                    "lung": LungImpactModel(joblib.load(LUNG_MODEL_PATH), medians),
                    "forecaster": DepletionForecaster(joblib.load(FORECASTER_PATH)),
                    "ranker": CohortPercentileRanker(cohort["daily_puffs"].to_numpy()),
                    "news": NewsCurator(session),
                }
            return cls._cache

    @classmethod
    def invalidate_news(cls, session: Session) -> None:
        with cls._lock:
            if cls._cache:
                cls._cache["news"] = NewsCurator(session)

    @classmethod
    def clear(cls) -> None:
        with cls._lock:
            cls._cache = {}


# --------------------------------------------------------------------------- #
# Dashboard assembly
# --------------------------------------------------------------------------- #
def last_packet(session: Session, user_id: int, now: datetime) -> BlePacket | None:
    return (
        session.query(BlePacket)
        .filter(BlePacket.user_id == user_id, BlePacket.timestamp <= now)
        .order_by(BlePacket.timestamp.desc(), BlePacket.id.desc())
        .first()
    )


def build_dashboard(session: Session, user: User) -> dict:
    eng = Engines.get(session)
    now = sim_now(user)
    puffs = load_puffs(session, user.id, now)
    lp = last_packet(session, user.id, now)
    feats = compute_features(puffs, now, user.tenure_days, lp)

    lung = eng["lung"].predict(feats)
    lung.update(
        {
            "daily_puffs": round(feats["daily_puffs"], 1),
            "avg_puff_duration_ms": round(feats["avg_puff_duration_ms"]),
            "long_draws_per_day": round(feats["long_draws_per_day"], 1),
            "model": "HistGradientBoostingRegressor · ablation attributions",
        }
    )

    detector = RelapseWindowDetector().fit(puffs, now)
    windows = detector.windows(now)
    nxt = min(range(len(windows)), key=lambda i: windows[i]["seconds_to_start"]) if windows else None
    relapse = {
        "windows": windows,
        "next_window_index": nxt,
        "hourly_profile": detector.hourly.round(3).tolist(),
        "now_minute": now.hour * 60 + now.minute,
        "model": "Recency-weighted von Mises circular KDE (bw 30 min, t½ 7 d)",
    }

    battery_pct = mv_to_soc(lp.battery_voltage_mv) if lp else 100.0
    liquid_pct = lp.e_liquid_remaining_pct if lp else 100.0
    depletion = eng["forecaster"].forecast(puffs, battery_pct, liquid_pct, now, detector.hourly)
    depletion["model"] = "Poisson GBM hourly rollout × personalised drain regression"

    percentile = eng["ranker"].rank(feats["daily_puffs"])
    percentile["model"] = "Empirical CDF over 10k-user reference cohort"

    news = eng["news"].pick(feats, now.date())

    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    puffs_today = sum(1 for p in puffs if p.ts >= today_start)
    age = (now - lp.timestamp).total_seconds() if lp else None
    ble = {
        "connected": True,
        "link_mode": user.link_mode,
        "device_name": user.device_name,
        "device_id": user.device_id,
        "firmware": user.firmware,
        "service_uuid": SERVICE_UUID,
        "rssi_dbm": -58 - (user.packet_seq % 7),
        "last_packet_at": lp.timestamp.isoformat(timespec="seconds") if lp else None,
        "last_packet_age_s": round(age) if age is not None else None,
        "last_packet_hex": lp.raw_hex if lp else None,
        "packets_total": user.packet_seq,
        "puffs_today": puffs_today,
        "puffs_last_24h": feats["puffs_last_24h"],
        "battery_pct": round(battery_pct, 1),
        "battery_voltage_mv": lp.battery_voltage_mv if lp else None,
        "e_liquid_pct": round(liquid_pct, 1),
        "coil_wattage": feats["coil_wattage"],
        "nicotine_strength_pct": feats["nicotine_strength_pct"],
    }

    return {
        "user_id": user.id,
        "user_name": user.name,
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "sim_now": now.isoformat(timespec="seconds"),
        "sim_offset_hours": round((user.sim_offset_s or 0) / 3600, 2),
        "ble": ble,
        "lung": lung,
        "relapse": relapse,
        "depletion": depletion,
        "percentile": percentile,
        "news": news,
        "features": {k: (round(v, 3) if isinstance(v, float) else v) for k, v in feats.items()},
    }


def build_news_feed(session: Session, user: User) -> dict:
    eng = Engines.get(session)
    now = sim_now(user)
    puffs = load_puffs(session, user.id, now)
    feats = compute_features(puffs, now, user.tenure_days, last_packet(session, user.id, now))
    feed = eng["news"].feed(feats, now.date())
    feed["corpus_size"] = len(eng["news"].articles)
    return feed
