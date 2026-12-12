"""Build a ready-to-test profile: a few days of answers that make the model learn a
craving time starting a few minutes from now, with craving alerts switched on.

Used by POST /api/admin/test-profile (and DELETE /api/admin/profile/{username} to remove it) (needs ADMIN_KEY) to try notifications end to end
without waiting days for real data. The answers go through the normal services with a
shifted clock, so they are stored exactly like real ones.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from core.clock import fmt_clock, utcnow, zone
from core.database import NotificationSettings, User
from domain.auth_service import AuthService
from domain.errors import NotFound
from domain.taper_engine import TaperService
from domain.todo_service import TodoService
from schemas import CheckinRequest, StartDeviceRequest, SeedProfileOut, SeedProfileRequest

HEAVY_MINUTES = 90
PERIOD = timedelta(hours=1)


def create_test_profile(session: Session, req: SeedProfileRequest, analytics_factory) -> SeedProfileOut:
    now = utcnow()
    tz = zone(req.timezone)
    user_id = "test_" + secrets.token_hex(8)
    shifted = {"t": now - timedelta(days=req.days, hours=1)}
    taper = TaperService(session, lambda: shifted["t"])
    taper.start_device(
        StartDeviceRequest(user_id=user_id, preset="disposable_5000", baseline_days=4, years_vaping=2, timezone=req.timezone)
    )
    user = session.get(User, user_id)
    user.wake_minute, user.sleep_minute = 8 * 60, 2 * 60  # awake 8 AM – 2 AM, so late-night tests work
    session.commit()
    TodoService(session).create_todo(user_id, "Finish problem set 4", "tonight at midnight", "lose 2 hours of sleep")

    heavy_from = now + timedelta(minutes=req.starts_in_minutes)
    cur, i = shifted["t"] + timedelta(minutes=5), 0
    while cur + PERIOD < now - timedelta(minutes=10):
        end = cur + PERIOD
        if not (2 <= _local_hour(cur, tz) < 8):  # asleep 2–8 AM: no answers
            puffs = 24 if _in_daily_band(cur, end, heavy_from) else (2 if i % 3 else 0)
            shifted["t"] = end + timedelta(minutes=2)
            taper.log_checkin(
                CheckinRequest(
                    user_id=user_id,
                    did_you_puff="yes" if puffs else "no",
                    puffs_taken=puffs,
                    period_start=cur,
                    period_end=end,
                    source="notification",
                    client_ref=f"seed{i}",
                )
            )
            i += 1
        cur = end

    settings = session.get(NotificationSettings, user_id)
    settings.learning_enabled = True
    settings.intervention_enabled = True
    settings.changed_at = now
    session.commit()
    AuthService(session).register(user_id, req.username, req.password, None)

    analytics = analytics_factory(TaperService(session))
    times = [f"{fmt_clock(w.start_minute)} – {fmt_clock(w.end_minute)}" for w in analytics.craving_windows(user_id)]
    return SeedProfileOut(user_id=user_id, username=req.username.lower(), craving_times=times)


def _local_hour(utc_naive: datetime, tz) -> int:
    return utc_naive.replace(tzinfo=zone("UTC")).astimezone(tz).hour


def _in_daily_band(start: datetime, end: datetime, band_start: datetime) -> bool:
    """Does [start, end) overlap the daily band [band_start, +HEAVY_MINUTES) on its own day?"""
    days_back = (band_start - start).days
    for d in (days_back, days_back + 1):
        a = band_start - timedelta(days=d)
        b = a + timedelta(minutes=HEAVY_MINUTES)
        if start < b and a < end:
            return True
    return False


def delete_profile(session: Session, username: str) -> int:
    """Delete a login and everything stored for its profile. Returns rows removed."""
    from core.database import Account, AuthSession, Checkin, CravingFeedback, Device, PushSubscription, TodoItem

    account = session.query(Account).filter(Account.username == username.strip().lower()).one_or_none()
    if account is None:
        raise NotFound("No account with that username.")
    uid = account.user_id
    removed = 0
    # children first: Postgres enforces the foreign keys
    for model in (Checkin, CravingFeedback, TodoItem, PushSubscription, AuthSession, Device, Account, NotificationSettings):
        removed += session.query(model).filter(model.user_id == uid).delete(synchronize_session=False)
    removed += session.query(User).filter(User.id == uid).delete(synchronize_session=False)
    session.commit()
    return removed
