"""Interval arithmetic on naive-UTC timelines, aware of the user's waking hours."""
from __future__ import annotations

from datetime import datetime, time, timedelta
from typing import Iterable, Sequence
from zoneinfo import ZoneInfo

from core.clock import to_local, to_utc_naive

Interval = tuple[datetime, datetime]


def awake_minutes_per_day(wake_minute: int, sleep_minute: int) -> int:
    return (sleep_minute - wake_minute) % 1440 or 1440


def local_day_start(day, tz: ZoneInfo) -> datetime:
    """Local midnight of `day`, as naive UTC."""
    return to_utc_naive(datetime.combine(day, time(), tzinfo=tz))


def at_local_minute(day, minute: int, tz: ZoneInfo) -> datetime:
    """`day` + `minute` minutes in local wall time (minute may exceed 1440), as naive UTC."""
    extra_days, m = divmod(int(minute), 1440)
    wall = datetime.combine(day + timedelta(days=extra_days), time(m // 60, m % 60), tzinfo=tz)
    return to_utc_naive(wall)


def awake_segments(start: datetime, end: datetime, tz: ZoneInfo, wake: int, sleep: int) -> list[Interval]:
    """Waking-hour segments (naive UTC) that intersect [start, end)."""
    if end <= start:
        return []
    length = awake_minutes_per_day(wake, sleep)
    day = to_local(start, tz).date() - timedelta(days=1)
    last = to_local(end, tz).date()
    out: list[Interval] = []
    while day <= last:
        a = at_local_minute(day, wake, tz)
        b = at_local_minute(day, wake + length, tz)
        lo, hi = max(a, start), min(b, end)
        if hi > lo:
            out.append((lo, hi))
        day += timedelta(days=1)
    return out


def merge(intervals: Iterable[Interval]) -> list[Interval]:
    out: list[Interval] = []
    for a, b in sorted(i for i in intervals if i[1] > i[0]):
        if out and a <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    return out


def hours(intervals: Iterable[Interval]) -> float:
    return sum((b - a).total_seconds() for a, b in intervals) / 3600


def intersect(xs: Sequence[Interval], ys: Sequence[Interval]) -> list[Interval]:
    out: list[Interval] = []
    for a, b in xs:
        for c, d in ys:
            lo, hi = max(a, c), min(b, d)
            if hi > lo:
                out.append((lo, hi))
    return out


def overlap_hours(a: Interval, b: Interval) -> float:
    lo, hi = max(a[0], b[0]), min(a[1], b[1])
    return max(0.0, (hi - lo).total_seconds() / 3600)
