"""Train & persist Vapict's learned models and write metrics.json.

* LungImpactModel      – HistGradientBoostingRegressor on the 10k cohort.
* DepletionForecaster  – Poisson HistGradientBoosting hourly puff-count model
                         trained on the user's own BLE history; it drives the
                         battery / e-liquid run-out simulation.

Run directly:  ``python -m app.ml.train``
"""
from __future__ import annotations

import json
from datetime import datetime

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import KFold, cross_val_score, train_test_split
from sqlalchemy.orm import Session

from app.database import MODEL_DIR, BlePacket, CohortStat, SessionLocal
from app.ml.features import (
    LUNG_FEATURES,
    build_hourly_frame,
    circular_kde,
    density_by_hour,
    hourly_counts,
    recency_weights,
)
from app.ml.generate_data import DEMO_USER_ID

LUNG_MODEL_PATH = MODEL_DIR / "lung_impact_model.joblib"
FORECASTER_PATH = MODEL_DIR / "depletion_forecaster.joblib"
METRICS_PATH = MODEL_DIR / "metrics.json"


def _rmse(y, p) -> float:
    return float(np.sqrt(mean_squared_error(y, p)))


def train_lung_model(cohort: pd.DataFrame, seed: int = 0) -> tuple[HistGradientBoostingRegressor, dict]:
    X = cohort[LUNG_FEATURES].to_numpy()
    y = cohort["lung_efficiency_loss_pct"].to_numpy()
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.2, random_state=seed)

    def make():
        return HistGradientBoostingRegressor(
            max_iter=400, learning_rate=0.06, max_leaf_nodes=31, l2_regularization=0.1, random_state=seed
        )

    model = make().fit(X_tr, y_tr)
    pred = model.predict(X_te)

    # Calibration: decile reliability table + slope of actual ~ predicted.
    order = np.argsort(pred)
    bins = np.array_split(order, 10)
    reliability = [
        {"pred_mean": round(float(pred[b].mean()), 3), "actual_mean": round(float(y_te[b].mean()), 3)} for b in bins
    ]
    slope, intercept = np.polyfit(pred, y_te, 1)
    cv = cross_val_score(make(), X, y, cv=KFold(5, shuffle=True, random_state=seed), scoring="neg_root_mean_squared_error")

    metrics = {
        "model": "HistGradientBoostingRegressor",
        "n_train": int(len(X_tr)),
        "n_test": int(len(X_te)),
        "rmse": round(_rmse(y_te, pred), 4),
        "mae": round(float(mean_absolute_error(y_te, pred)), 4),
        "r2": round(float(r2_score(y_te, pred)), 4),
        "baseline_rmse_mean_predictor": round(_rmse(y_te, np.full_like(y_te, y_tr.mean())), 4),
        "cv5_rmse_mean": round(float(-cv.mean()), 4),
        "cv5_rmse_std": round(float(cv.std()), 4),
        "calibration_slope": round(float(slope), 4),
        "calibration_intercept": round(float(intercept), 4),
        "reliability_deciles": reliability,
    }
    # Refit on everything for serving.
    final = make().fit(X, y)
    return final, metrics


def train_forecaster(puff_times: list[datetime], end: datetime, test_days: int = 5) -> tuple[dict, dict]:
    start = min(puff_times)
    counts = hourly_counts(puff_times, start, end)
    split_ts = counts.index[-1] - pd.Timedelta(days=test_days)

    train_times = [t for t in puff_times if t < split_ts]
    mins = np.array([t.hour * 60 + t.minute for t in train_times])
    dens_h = density_by_hour(circular_kde(mins, recency_weights(train_times, split_ts.to_pydatetime())))

    X, y, ts = build_hourly_frame(counts, dens_h)
    ts = pd.DatetimeIndex(ts)
    tr, te = ts < split_ts, ts >= split_ts

    def make():
        return HistGradientBoostingRegressor(
            loss="poisson", max_iter=150, learning_rate=0.04, max_leaf_nodes=7, min_samples_leaf=25,
            l2_regularization=1.0, random_state=0,
        )

    model = make().fit(X[tr], y[tr])
    pred = model.predict(X[te])
    lag24 = np.nan_to_num(X[te][:, 6], nan=y[tr].mean())
    same7 = np.nan_to_num(X[te][:, 7], nan=y[tr].mean())

    metrics = {
        "model": "HistGradientBoostingRegressor(loss=poisson) + recursive hourly rollout",
        "n_train_hours": int(tr.sum()),
        "n_test_hours": int(te.sum()),
        "rmse_puffs_per_hour": round(_rmse(y[te], pred), 4),
        "mae_puffs_per_hour": round(float(mean_absolute_error(y[te], pred)), 4),
        "baseline_rmse_seasonal_naive_lag24": round(_rmse(y[te], lag24), 4),
        "baseline_rmse_same_hour_7d_mean": round(_rmse(y[te], same7), 4),
        "baseline_rmse_constant_rate": round(_rmse(y[te], np.full_like(y[te], y[tr].mean())), 4),
        "test_total_puffs_actual": int(y[te].sum()),
        "test_total_puffs_predicted": round(float(pred.sum()), 1),
    }
    final = make().fit(X, y)
    return {"model": final, "trained_at": end.isoformat()}, metrics


def train_all(session: Session, user_id: int = DEMO_USER_ID, now: datetime | None = None) -> dict:
    now = now or datetime.now()
    cohort = pd.read_sql(session.query(CohortStat).statement, session.bind)
    lung_model, lung_metrics = train_lung_model(cohort)
    joblib.dump({"model": lung_model, "features": LUNG_FEATURES}, LUNG_MODEL_PATH)

    puff_times = [
        t
        for (t,) in session.query(BlePacket.timestamp)
        .filter(BlePacket.user_id == user_id, BlePacket.kind == "puff", BlePacket.timestamp <= now)
        .order_by(BlePacket.timestamp)
    ]
    forecaster, fc_metrics = train_forecaster(puff_times, now)
    joblib.dump(forecaster, FORECASTER_PATH)

    metrics = {
        "generated_at": now.isoformat(timespec="seconds"),
        "lung_impact_model": lung_metrics,
        "depletion_forecaster": fc_metrics,
        "cohort_size": int(len(cohort)),
        "history_puffs": len(puff_times),
    }
    METRICS_PATH.write_text(json.dumps(metrics, indent=2))
    return metrics


if __name__ == "__main__":
    from app.database import init_db
    from app.ml.generate_data import seed_database

    init_db()
    with SessionLocal() as s:
        if s.query(CohortStat).count() == 0:
            print("seeding:", seed_database(s))
        m = train_all(s)
        print(json.dumps({k: {kk: vv for kk, vv in v.items() if kk != "reliability_deciles"} if isinstance(v, dict) else v for k, v in m.items()}, indent=2))
