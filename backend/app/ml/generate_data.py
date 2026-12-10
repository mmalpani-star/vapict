"""Synthetic-but-calibrated data generation.

* ``generate_cohort``     – 10,000 adult vaper reference cohort. Marginals are
  parameterised to the ranges reported for adult e-cigarette users in the
  PATH Study / NHANES and puff-topography literature (median draw ~3 s,
  lognormal daily puff counts, pod vs. open-system device mix).
* ``lung_loss_truth``     – the epidemiological dose-response used to label the
  cohort with an *estimated respiratory-efficiency loss* (%). Saturating
  exposure curve in aerosol-volume-years with nicotine and long-draw penalties.
* ``generate_user_history`` – 30 days of BLE packets for the demo user, driven by
  the same behaviour + physics model the live simulator uses.

Run directly:  ``python -m app.ml.generate_data``
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from sqlalchemy import delete, insert
from sqlalchemy.orm import Session

from app.ble_simulator import DeviceState, HabitProfile, generate_puff_times, sample_puff_duration
from app.database import BlePacket, CohortStat, NewsArticle, SessionLocal, User, init_db

DEMO_USER_ID = 1
COHORT_SIZE = 10_000


# --------------------------------------------------------------------------- #
# Cohort
# --------------------------------------------------------------------------- #
def lung_loss_truth(daily_puffs, avg_puff_duration_ms, coil_wattage, nicotine_strength_pct, tenure_days):
    """Dose-response: aerosol-volume-years -> % respiratory efficiency loss (0-26%)."""
    dur_s = np.asarray(avg_puff_duration_ms, dtype=float) / 1000.0
    aerosol_per_day = np.asarray(daily_puffs) * dur_s * np.sqrt(np.asarray(coil_wattage) / 10.0)
    years = np.asarray(tenure_days) / 365.0
    nic_factor = 1.0 + 0.08 * np.asarray(nicotine_strength_pct)
    long_draw_penalty = 1.0 + 0.35 * np.clip(dur_s - 3.2, 0, None)
    dose = aerosol_per_day * years * nic_factor * long_draw_penalty
    return 26.0 * (1.0 - np.exp(-dose / 3000.0))


def generate_cohort(n: int = COHORT_SIZE, seed: int = 7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    is_pod = rng.random(n) < 0.72  # closed pod systems dominate adult use

    daily_puffs = np.clip(rng.lognormal(math.log(85), 0.62, n), 5, 900)
    avg_dur = np.clip(rng.normal(2900, 600, n) + np.where(is_pod, 0, 450), 1200, 7000)
    wattage = np.where(
        is_pod,
        np.clip(rng.normal(11.5, 2.2, n), 6, 20),
        np.clip(rng.lognormal(math.log(55), 0.35, n), 20, 120),
    )
    nic = np.where(
        is_pod,
        rng.choice([2.0, 3.0, 3.5, 5.0], n, p=[0.15, 0.25, 0.15, 0.45]),
        rng.choice([0.3, 0.6, 1.2], n, p=[0.45, 0.40, 0.15]),
    )
    tenure = np.clip(rng.gamma(1.6, 380, n), 14, 4000)

    loss = lung_loss_truth(daily_puffs, avg_dur, wattage, nic, tenure)
    loss = np.clip(loss + rng.normal(0, 0.7, n), 0, 35)

    return pd.DataFrame(
        {
            "daily_puffs": daily_puffs.round(1),
            "avg_puff_duration_ms": avg_dur.round(0),
            "coil_wattage": wattage.round(1),
            "nicotine_strength_pct": nic,
            "tenure_days": tenure.round(0),
            "lung_efficiency_loss_pct": loss.round(2),
        }
    )


# --------------------------------------------------------------------------- #
# Demo user history
# --------------------------------------------------------------------------- #
def generate_user_history(end: datetime, days: int = 30, seed: int = 42, user_id: int = DEMO_USER_ID) -> list[dict]:
    rng = np.random.default_rng(seed)
    profile = HabitProfile()
    state = DeviceState(battery_soc=100.0, liquid_pct=100.0, coil_wattage=12.5, nicotine_strength_pct=5.0)
    start = (end - timedelta(days=days)).replace(minute=0, second=0, microsecond=0)

    times, _ = generate_puff_times(start, end, rng, profile)
    packets: list[dict] = []
    for ts, relapse in times:
        # User behaviour around the hardware: recharge when low, swap empty pods.
        if state.battery_soc < 15:
            state.battery_soc = 100.0
            packets.append(state.packet(ts - timedelta(minutes=2), 0, rng, kind="heartbeat"))
        if state.liquid_pct < 2:
            state.liquid_pct = 100.0
            packets.append(state.packet(ts - timedelta(minutes=1), 0, rng, kind="heartbeat"))
        dur = sample_puff_duration(rng, profile, relapse)
        state.apply_puff(dur)
        packets.append(state.packet(ts, dur, rng))

    for i, p in enumerate(packets):
        p.update(user_id=user_id, source="history", seq=i)
    return packets


# --------------------------------------------------------------------------- #
# Seeding
# --------------------------------------------------------------------------- #
def seed_database(session: Session, now: datetime | None = None, seed: int = 42) -> dict:
    from app.ml.news_curator import CURATED_ARTICLES  # local import: avoid cycle

    now = now or datetime.now()
    init_db()
    for model in (BlePacket, User, CohortStat):
        session.execute(delete(model))

    history = generate_user_history(now, seed=seed)
    session.add(
        User(
            id=DEMO_USER_ID,
            name="Demo User",
            device_name="Vapict Pod S1",
            device_id="VP-7A9C-01",
            tenure_days=800,
            sim_offset_s=0.0,
            packet_seq=len(history),
        )
    )
    session.flush()

    cohort = generate_cohort()
    session.execute(insert(CohortStat), cohort.to_dict("records"))

    session.execute(insert(BlePacket), [{k: v for k, v in p.items() if k != "binge"} for p in history])

    existing = {t for (t,) in session.query(NewsArticle.title).all()}
    for art in CURATED_ARTICLES:
        if art["title"] not in existing:
            session.add(NewsArticle(**art, origin="curated"))

    session.commit()
    return {"cohort": len(cohort), "packets": len(history)}


if __name__ == "__main__":
    with SessionLocal() as s:
        print(seed_database(s))
