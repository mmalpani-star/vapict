"""LungImpactModel: HistGradientBoostingRegressor over the reference cohort,
with single-feature ablation attributions ("how much of your estimate goes away
if this one habit were typical?")."""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_squared_error, r2_score
from sklearn.model_selection import train_test_split

from ml.reference_cohort import LUNG_FEATURES
from schemas import LungDriver, LungInsight

DISCLAIMER = "An estimate based on population studies, not a medical test."


def train_lung_model(cohort: pd.DataFrame, seed: int = 0) -> tuple[dict, dict]:
    X = cohort[LUNG_FEATURES].to_numpy()
    y = cohort["lung_loss_pct"].to_numpy()
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.2, random_state=seed)

    def make() -> HistGradientBoostingRegressor:
        return HistGradientBoostingRegressor(max_iter=300, learning_rate=0.06, max_leaf_nodes=31, l2_regularization=0.1, random_state=seed)

    pred = make().fit(X_tr, y_tr).predict(X_te)
    metrics = {
        "rmse": round(float(np.sqrt(mean_squared_error(y_te, pred))), 4),
        "r2": round(float(r2_score(y_te, pred)), 4),
        "baseline_rmse_mean": round(float(np.sqrt(mean_squared_error(y_te, np.full_like(y_te, y_tr.mean())))), 4),
        "n_train": int(len(X_tr)),
    }
    return {"model": make().fit(X, y), "features": LUNG_FEATURES}, metrics


class LungImpactModel:
    _LABELS = {"daily_puffs": "Puffs a day", "nicotine_pct": "Nicotine", "tenure_years": "Years vaping"}

    def __init__(self, bundle: dict, cohort_medians: dict[str, float]):
        self._model = bundle["model"]
        self._features = bundle["features"]
        self._medians = cohort_medians

    def predict(self, features: dict[str, float]) -> LungInsight:
        x = np.array([[features[k] for k in self._features]], dtype=float)
        base = float(np.clip(self._model.predict(x)[0], 0, 40))
        ablated = np.repeat(x, len(self._features), axis=0)
        for i, k in enumerate(self._features):
            ablated[i, i] = self._medians[k]
        contrib = {k: base - float(a) for k, a in zip(self._features, self._model.predict(ablated))}
        total = sum(max(v, 0) for v in contrib.values()) or 1.0
        typical = np.array([[self._medians[k] for k in self._features]], dtype=float)
        return LungInsight(
            loss_pct=round(base, 1),
            cohort_median_loss_pct=round(float(self._model.predict(typical)[0]), 1),
            daily_puffs=round(features["daily_puffs"], 1),
            drivers=[
                LungDriver(
                    feature=k,
                    label=self._LABELS[k],
                    value=self._value(k, features[k]),
                    contribution_pct=round(v, 2),
                    share=round(max(v, 0) / total, 3),
                )
                for k, v in sorted(contrib.items(), key=lambda kv: -kv[1])
            ],
            disclaimer=DISCLAIMER,
        )

    @staticmethod
    def _value(k: str, v: float) -> str:
        if k == "daily_puffs":
            return f"{v:.0f}"
        if k == "nicotine_pct":
            return f"{v:g}%"
        return f"{v:.1f}"
