"""Vapict API: FastAPI entrypoint.

    uvicorn main:app --reload --port 8000
"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from core.bootstrap import ensure_ready
from core.clock import utcnow
from domain.errors import DomainError
from routers import admin, auth, checkin, craving, dashboard, device, push, schedule, todos

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI):
    await run_in_threadpool(ensure_ready)
    yield


app = FastAPI(title="Vapict API", version="2.0.0", lifespan=lifespan)


@app.middleware("http")
async def _ready_guard(request: Request, call_next):
    # Serverless runtimes may skip the lifespan hook; make sure setup ran once.
    await run_in_threadpool(ensure_ready)
    return await call_next(request)


app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(DomainError)
async def _domain_error(_: Request, exc: DomainError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})


app.include_router(device.router)
app.include_router(checkin.router)
app.include_router(schedule.router)
app.include_router(dashboard.router)
app.include_router(todos.router)
app.include_router(auth.router)
app.include_router(push.router)
app.include_router(craving.router)
app.include_router(admin.router)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "time": utcnow().isoformat(timespec="seconds") + "Z"}
