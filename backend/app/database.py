"""SQLite persistence layer (SQLAlchemy 2.x).

Tables
------
users          – one row per Vapict user / paired device (+ simulated clock offset)
ble_packets    – every decoded GATT telemetry notification (history + live)
cohort_stats   – 10,000-user reference cohort used by the ECDF ranker / lung model
news_articles  – curated offline studies + live RSS items for the NewsCurator
"""
from __future__ import annotations

import os
from datetime import datetime
from pathlib import Path

from sqlalchemy import (
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    create_engine,
)
from sqlalchemy.orm import declarative_base, sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent
# On Vercel (serverless) only /tmp is writable; the demo DB and models live there per instance.
_DEFAULT_DATA = Path("/tmp/vapict") if os.environ.get("VERCEL") else BACKEND_DIR / "data"
DATA_DIR = Path(os.environ.get("VAPICT_DATA_DIR", _DEFAULT_DATA))
DATA_DIR.mkdir(parents=True, exist_ok=True)
MODEL_DIR = DATA_DIR / "models"
MODEL_DIR.mkdir(parents=True, exist_ok=True)

DB_URL = os.environ.get("VAPICT_DB_URL", f"sqlite:///{DATA_DIR / 'vapict.db'}")

engine = create_engine(DB_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
Base = declarative_base()


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True)
    name = Column(String(80), nullable=False)
    device_name = Column(String(80), nullable=False, default="Vapict Pod S1")
    device_id = Column(String(32), nullable=False, default="VP-7A9C-01")
    firmware = Column(String(16), nullable=False, default="1.4.2")
    tenure_days = Column(Integer, nullable=False, default=800)
    # Demo "fast-forward": the user's clock = wall clock + sim_offset_s
    sim_offset_s = Column(Float, nullable=False, default=0.0)
    link_mode = Column(String(20), nullable=False, default="simulated")
    packet_seq = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, nullable=False, default=datetime.now)


class BlePacket(Base):
    __tablename__ = "ble_packets"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    timestamp = Column(DateTime, nullable=False)
    puff_duration_ms = Column(Integer, nullable=False)
    coil_wattage = Column(Float, nullable=False)
    battery_voltage_mv = Column(Integer, nullable=False)
    e_liquid_remaining_pct = Column(Float, nullable=False)
    nicotine_strength_pct = Column(Float, nullable=False)
    kind = Column(String(12), nullable=False, default="puff")  # puff | heartbeat
    source = Column(String(12), nullable=False, default="history")  # history|sim|webble|api
    seq = Column(Integer, nullable=True)
    raw_hex = Column(String(64), nullable=True)

    __table_args__ = (Index("ix_packets_user_ts", "user_id", "timestamp"),)


class CohortStat(Base):
    __tablename__ = "cohort_stats"

    id = Column(Integer, primary_key=True)
    daily_puffs = Column(Float, nullable=False)
    avg_puff_duration_ms = Column(Float, nullable=False)
    coil_wattage = Column(Float, nullable=False)
    nicotine_strength_pct = Column(Float, nullable=False)
    tenure_days = Column(Float, nullable=False)
    lung_efficiency_loss_pct = Column(Float, nullable=False)


class NewsArticle(Base):
    __tablename__ = "news_articles"

    id = Column(Integer, primary_key=True)
    title = Column(String(300), nullable=False, unique=True)
    source = Column(String(120), nullable=False)
    url = Column(String(600), nullable=False)
    published = Column(String(40), nullable=False)
    summary = Column(Text, nullable=False)
    tags = Column(String(300), nullable=False, default="")
    origin = Column(String(12), nullable=False, default="curated")  # curated | rss
    fetched_at = Column(DateTime, nullable=False, default=datetime.now)


def init_db() -> None:
    Base.metadata.create_all(engine)


def get_session():
    """FastAPI dependency."""
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
