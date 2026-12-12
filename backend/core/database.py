"""SQLAlchemy persistence (SQLite locally, any SQLAlchemy URL via DATABASE_URL).

Tables
------
users                  one row per app install (client-generated id), timezone, wake/sleep times
notification_settings  check-in and craving-alert switches (independent) and the check-in schedule
devices                every vape the user has started: rated capacity, taper target, learned capacity
checkins               "Did you puff?" answers: period covered + puffs taken
cohort_stats           reference population for the lung model and the percentile ranker
news_articles          curated studies + live RSS items for the NewsCurator
accounts               optional username + password for a profile (scrypt hash)
auth_sessions          signed-in devices (SHA-256 of the bearer token)
craving_feedback       "Was this a craving time for you?" answers per window and day
push_subscriptions     Web Push endpoints (laptop browser, iPhone Home Screen app) per profile
"""
from __future__ import annotations

from sqlalchemy import (
    event,
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    create_engine,
)
from sqlalchemy.orm import declarative_base, sessionmaker

from core.clock import utcnow
from core.config import DATA_DIR, DATABASE_URL, MODEL_DIR

DATA_DIR.mkdir(parents=True, exist_ok=True)
MODEL_DIR.mkdir(parents=True, exist_ok=True)

_sqlite = DATABASE_URL.startswith("sqlite")
engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if _sqlite else {},
    pool_pre_ping=not _sqlite,
)
if _sqlite:
    # Enforce foreign keys like Postgres does, so local runs and tests catch ordering bugs.
    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn, _):
        dbapi_conn.execute("PRAGMA foreign_keys=ON")


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
Base = declarative_base()


class User(Base):
    __tablename__ = "users"

    id = Column(String(64), primary_key=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    timezone = Column(String(64), nullable=False, default="UTC")
    years_vaping = Column(Float, nullable=True)
    goal_days = Column(Integer, nullable=False, default=14)
    wake_minute = Column(Integer, nullable=False, default=8 * 60)
    sleep_minute = Column(Integer, nullable=False, default=23 * 60)


class NotificationSettings(Base):
    __tablename__ = "notification_settings"

    user_id = Column(String(64), ForeignKey("users.id"), primary_key=True)
    # Two independent switches: Phase 1 check-ins and Phase 2 craving alerts can run together.
    learning_enabled = Column(Boolean, nullable=False, default=True)
    intervention_enabled = Column(Boolean, nullable=False, default=False)
    mode = Column(String(10), nullable=False, default="interval")  # interval | windows
    interval_hours = Column(Float, nullable=False, default=2.0)
    windows_json = Column(Text, nullable=False, default="[]")
    changed_at = Column(DateTime, nullable=False, default=utcnow)


class Device(Base):
    __tablename__ = "devices"

    id = Column(Integer, primary_key=True)
    user_id = Column(String(64), ForeignKey("users.id"), nullable=False)
    preset_key = Column(String(32), nullable=False)
    label = Column(String(80), nullable=False)
    rated_puffs = Column(Integer, nullable=False)
    nicotine_pct = Column(Float, nullable=False)
    eliquid_ml = Column(Float, nullable=True)
    baseline_days = Column(Float, nullable=False)
    target_days = Column(Float, nullable=False)
    # Real-puff capacity: box counts are optimistic, so Vapict learns what a vape holds for this user.
    capacity_puffs = Column(Float, nullable=True)
    capacity_source = Column(String(16), nullable=False, default="box")  # box | your_estimate | last_vapes
    started_at = Column(DateTime, nullable=False, default=utcnow)
    ended_at = Column(DateTime, nullable=True)
    end_reason = Column(String(12), nullable=True)  # empty | not_empty
    puffs_used_at_end = Column(Float, nullable=True)

    __table_args__ = (Index("ix_devices_user_started", "user_id", "started_at"),)


class Checkin(Base):
    __tablename__ = "checkins"

    id = Column(Integer, primary_key=True)
    user_id = Column(String(64), ForeignKey("users.id"), nullable=False)
    device_id = Column(Integer, ForeignKey("devices.id"), nullable=False)
    client_ref = Column(String(64), nullable=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    period_start = Column(DateTime, nullable=False)
    period_end = Column(DateTime, nullable=False)
    did_puff = Column(Boolean, nullable=False)
    puffs_taken = Column(Integer, nullable=False, default=0)
    estimated = Column(Boolean, nullable=False, default=False)
    source = Column(String(16), nullable=False, default="in_app")

    __table_args__ = (
        UniqueConstraint("user_id", "client_ref", name="uq_checkin_client_ref"),
        Index("ix_checkins_user_end", "user_id", "period_end"),
    )


class TodoItem(Base):
    """A task the user would rather do than vape; surfaced in craving alerts."""

    __tablename__ = "todo_items"

    id = Column(Integer, primary_key=True)
    user_id = Column(String(64), ForeignKey("users.id"), nullable=False)
    title = Column(String(120), nullable=False)
    deadline = Column(String(60), nullable=True)  # free text: "8:00 PM", "Tonight before midnight"
    consequence = Column(String(160), nullable=True)  # "I lose 2 hours of sleep tonight"
    completed = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    completed_at = Column(DateTime, nullable=True)

    __table_args__ = (Index("ix_todos_user", "user_id", "completed"),)


class Account(Base):
    """Optional login for a profile, so the same data follows the user to any device."""

    __tablename__ = "accounts"

    user_id = Column(String(64), ForeignKey("users.id"), primary_key=True)
    username = Column(String(32), nullable=False, unique=True)  # stored lowercase
    password_hash = Column(String(200), nullable=False)  # scrypt$n$r$p$salt$hash
    created_at = Column(DateTime, nullable=False, default=utcnow)


class AuthSession(Base):
    """A signed-in device. Only a SHA-256 of the token is stored."""

    __tablename__ = "auth_sessions"

    token_hash = Column(String(64), primary_key=True)
    user_id = Column(String(64), ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    last_used_at = Column(DateTime, nullable=False, default=utcnow)

    __table_args__ = (Index("ix_auth_sessions_user", "user_id"),)


class CravingFeedback(Base):
    """The user's own answer to "was this predicted craving time right?" for one day."""

    __tablename__ = "craving_feedback"
    __table_args__ = (UniqueConstraint("user_id", "day", "start_minute", name="uq_craving_feedback"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(String(64), ForeignKey("users.id"), nullable=False, index=True)
    day = Column(Date, nullable=False)  # local date the window started on
    start_minute = Column(Integer, nullable=False)
    end_minute = Column(Integer, nullable=False)
    accurate = Column(Boolean, nullable=False)
    created_at = Column(DateTime, nullable=False, default=utcnow)


class PushSubscription(Base):
    """One browser/phone that receives Web Push for a profile."""

    __tablename__ = "push_subscriptions"

    endpoint = Column(String(1000), primary_key=True)
    user_id = Column(String(64), ForeignKey("users.id"), nullable=False, index=True)
    p256dh = Column(String(200), nullable=False)
    auth = Column(String(100), nullable=False)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    sent_json = Column(Text, nullable=False, default="[]")  # keys of notifications already handled


class CohortStat(Base):
    __tablename__ = "cohort_stats"

    id = Column(Integer, primary_key=True)
    daily_puffs = Column(Float, nullable=False)
    nicotine_pct = Column(Float, nullable=False)
    tenure_years = Column(Float, nullable=False)
    lung_loss_pct = Column(Float, nullable=False)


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
    fetched_at = Column(DateTime, nullable=False, default=utcnow)


def init_db() -> None:
    Base.metadata.create_all(engine)


def get_session():
    """FastAPI dependency: one session per request."""
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
