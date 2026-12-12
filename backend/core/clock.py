"""Time helpers. The database stores naive UTC; all time-of-day logic runs in the user's zone."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Callable
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

Clock = Callable[[], datetime]


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def is_valid_zone(name: str | None) -> bool:
    if not name:
        return False
    try:
        ZoneInfo(name)
        return True
    except (ZoneInfoNotFoundError, ValueError):
        return False


def zone(name: str | None) -> ZoneInfo:
    return ZoneInfo(name) if is_valid_zone(name) else ZoneInfo("UTC")


def to_utc_naive(dt: datetime) -> datetime:
    """Aware -> naive UTC. Naive input is assumed to already be UTC."""
    if dt.tzinfo is None:
        return dt
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


def to_local(utc_naive: datetime, tz: ZoneInfo) -> datetime:
    """Naive UTC -> aware local time."""
    return utc_naive.replace(tzinfo=timezone.utc).astimezone(tz)


def local_naive(utc_naive: datetime, tz: ZoneInfo) -> datetime:
    return to_local(utc_naive, tz).replace(tzinfo=None)


def iso_local(utc_naive: datetime | None, tz: ZoneInfo) -> str | None:
    return None if utc_naive is None else to_local(utc_naive, tz).isoformat(timespec="seconds")


def minute_of_day(dt: datetime) -> float:
    return dt.hour * 60 + dt.minute + dt.second / 60


def parse_hhmm(value: str) -> int:
    h, m = value.split(":")
    return int(h) * 60 + int(m)


def fmt_hhmm(minute: int) -> str:
    m = int(minute) % 1440
    return f"{m // 60:02d}:{m % 60:02d}"


def fmt_clock(minute: float) -> str:
    """690 -> '11:30 AM'."""
    m = int(round(minute)) % 1440
    h, mm = divmod(m, 60)
    return f"{h % 12 or 12}:{mm:02d} {'AM' if h < 12 else 'PM'}"
