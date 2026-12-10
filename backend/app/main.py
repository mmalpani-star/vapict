"""Vapict API – FastAPI entrypoint.

    uvicorn app.main:app --reload --port 8000
"""
from __future__ import annotations

import json
import logging
import threading
from contextlib import asynccontextmanager
from datetime import datetime, timedelta

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

from app.database import BlePacket, SessionLocal, User, init_db
from app.ml.generate_data import DEMO_USER_ID, seed_database
from app.ml.inference import Engines
from app.ml.news_curator import refresh_live_news
from app.ml.train import FORECASTER_PATH, LUNG_MODEL_PATH, METRICS_PATH, train_all
from app.routers import ble, dashboard

log = logging.getLogger("vapict")
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


_boot_lock = threading.Lock()
_booted = False


def ensure_bootstrapped() -> None:
    """Run bootstrap once per process (serverless runtimes may skip the lifespan hook)."""
    global _booted
    if _booted:
        return
    with _boot_lock:
        if not _booted:
            bootstrap()
            threading.Thread(target=_refresh_news_bg, daemon=True).start()
            _booted = True


def bootstrap(force: bool = False) -> None:
    """Seed + train on first run, or when the demo history has gone stale."""
    init_db()
    with SessionLocal() as s:
        user = s.get(User, DEMO_USER_ID)
        latest = s.query(BlePacket.timestamp).order_by(BlePacket.timestamp.desc()).first()
        stale = latest is None or latest[0] < datetime.now() - timedelta(hours=6)
        missing = not (LUNG_MODEL_PATH.exists() and FORECASTER_PATH.exists())
        if force or user is None or stale:
            log.info("seeding demo data: %s", seed_database(s))
            missing = True
        if missing:
            m = train_all(s)
            log.info(
                "trained: lung RMSE=%.3f R2=%.3f | forecaster RMSE=%.2f puffs/h",
                m["lung_impact_model"]["rmse"],
                m["lung_impact_model"]["r2"],
                m["depletion_forecaster"]["rmse_puffs_per_hour"],
            )
    Engines.clear()


def _refresh_news_bg() -> None:
    try:
        with SessionLocal() as s:
            n = refresh_live_news(s)
            if n:
                Engines.invalidate_news(s)
            log.info("live news: %d new RSS article(s)", n)
    except Exception as exc:  # never let news break the app
        log.warning("live news refresh failed: %s", exc)


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_bootstrapped()
    yield


app = FastAPI(title="Vapict API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def _bootstrap_guard(request, call_next):
    if not _booted:
        await run_in_threadpool(ensure_bootstrapped)
    return await call_next(request)


app.include_router(dashboard.router)
app.include_router(dashboard.news_router)
app.include_router(ble.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "time": datetime.now().isoformat(timespec="seconds")}


@app.get("/api/metrics")
def metrics():
    if not METRICS_PATH.exists():
        raise HTTPException(404, "models not trained yet")
    return json.loads(METRICS_PATH.read_text())
