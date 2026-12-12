"""Reference population of adult vapers (not the user's data).

Used to train the lung-impact model and to rank a user against others. The
marginals follow ranges reported for adult e-cigarette users (PATH Study /
NHANES and puff-topography literature): lognormal daily puff counts with a
median around 85, mostly 3–5% nicotine-salt pods, and a long-tailed history of
use. The label is an exposure dose-response: aerosol-years with a nicotine
penalty, saturating at ~26% estimated respiratory-efficiency loss.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

COHORT_SIZE = 10_000
TYPICAL_PUFF_SECONDS = 2.9
LUNG_FEATURES = ["daily_puffs", "nicotine_pct", "tenure_years"]


def lung_loss_truth(daily_puffs, nicotine_pct, tenure_years) -> np.ndarray:
    aerosol_per_day = np.asarray(daily_puffs, dtype=float) * TYPICAL_PUFF_SECONDS
    dose = aerosol_per_day * np.asarray(tenure_years, dtype=float) * (1.0 + 0.08 * np.asarray(nicotine_pct, dtype=float))
    return 26.0 * (1.0 - np.exp(-dose / 3000.0))


def generate_cohort(n: int = COHORT_SIZE, seed: int = 7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    is_pod = rng.random(n) < 0.72
    daily = np.clip(rng.lognormal(math.log(85), 0.62, n), 5, 900)
    nic = np.where(
        is_pod,
        rng.choice([2.0, 3.0, 3.5, 5.0], n, p=[0.15, 0.25, 0.15, 0.45]),
        rng.choice([0.3, 0.6, 1.2], n, p=[0.45, 0.40, 0.15]),
    )
    years = np.clip(rng.gamma(1.6, 1.04, n), 0.04, 11)
    loss = np.clip(lung_loss_truth(daily, nic, years) + rng.normal(0, 0.7, n), 0, 35)
    return pd.DataFrame(
        {
            "daily_puffs": daily.round(1),
            "nicotine_pct": nic,
            "tenure_years": years.round(2),
            "lung_loss_pct": loss.round(2),
        }
    )
