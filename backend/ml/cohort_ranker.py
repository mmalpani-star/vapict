"""CohortPercentileRanker: empirical CDF of daily puffs over the reference cohort."""
from __future__ import annotations

import math

import numpy as np

from schemas import CohortInsight


class CohortPercentileRanker:
    def __init__(self, daily_puffs: np.ndarray):
        self._values = np.sort(np.asarray(daily_puffs, dtype=float))
        self._p90 = float(np.quantile(self._values, 0.9))
        self._median = float(np.median(self._values))

    def rank(self, daily_puffs: float) -> CohortInsight:
        ecdf = float(np.searchsorted(self._values, daily_puffs, side="right") / len(self._values))
        in_top10 = daily_puffs > self._p90
        return CohortInsight(
            top_pct=max(0.1, round((1 - ecdf) * 100, 1)),
            percentile=round(ecdf * 100, 1),
            daily_puffs=round(daily_puffs, 1),
            cohort_size=len(self._values),
            cohort_median=round(self._median, 1),
            p90_threshold=round(self._p90, 1),
            in_top_10=in_top10,
            puffs_to_exit_top10=math.ceil(daily_puffs - self._p90) if in_top10 else 0,
        )
