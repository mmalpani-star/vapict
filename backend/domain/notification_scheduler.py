"""NotificationPolicyService: two independent notification switches.

learning_enabled      Phase 1, "Did you puff?" check-ins on the user's schedule:
                      either custom daily windows (asked at the end of each
                      window) or every N hours across waking hours.
intervention_enabled  Phase 2, a craving alert at the start of each learned
                      craving window ("Don't vape. Focus on <task>..."). Needs
                      learned windows to switch on.

The switches are independent: with both on, the craving model keeps learning
from the regular check-ins while alerts fire. With only alerts on, a short
"how did your craving time go?" check-in follows each window instead, so the
model still gets data. (With both on that extra check-in is skipped, because
the regular check-ins already cover the window; asking twice would double-count.)
Both off = paused.

The service returns concrete trigger times; the app schedules them as OS-level
local notifications (and re-syncs whenever the dashboard refreshes).
"""
from __future__ import annotations

import json
import zlib
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Optional, Sequence

from sqlalchemy.orm import Session

from core.clock import Clock, fmt_clock, fmt_hhmm, iso_local, parse_hhmm, to_local, utcnow, zone
from core.database import NotificationSettings, User
from domain import timeline
from domain.craving_alert import AlertContext, CravingAlertComposer
from domain.errors import Conflict, InvalidInput, NotFound
from domain.taper_engine import CheckinPoint
from schemas import (
    ComposedCravingAlert,
    DuePrompt,
    NotificationSettingsOut,
    NotificationState,
    ScheduledNotification,
    ScheduleRequest,
    TimeWindow,
)


@dataclass(frozen=True)
class CravingWindowSpec:
    """A learned craving window in local minutes of day (end may wrap past midnight)."""

    start_minute: int
    end_minute: int


@dataclass(frozen=True)
class _Trigger:
    at: datetime
    kind: str  # checkin | craving_alert | slip_checkin
    period_start: Optional[datetime]
    period_end: Optional[datetime]


class NotificationPolicyService:
    ALERT_LEAD_MINUTES = 0  # the alert lands as the craving time begins
    HORIZON_HOURS = 48
    MAX_SCHEDULED = 60  # iOS keeps at most 64 pending local notifications per app
    DUE_LOOKBACK_HOURS = 24
    MIN_WINDOW_MINUTES = 15
    MAX_WINDOW_MINUTES = 6 * 60
    MIN_AWAKE_HOURS = 4

    def __init__(self, session: Session, clock: Clock = utcnow):
        self._session = session
        self._now = clock
        self._composer = CravingAlertComposer()

    # ---- public API --------------------------------------------------------
    def state(
        self,
        user_id: str,
        craving_windows: Sequence[CravingWindowSpec],
        checkins: Sequence[CheckinPoint] = (),
        active_since: Optional[datetime] = None,
        alert_context: Optional[AlertContext] = None,
    ) -> NotificationState:
        """Settings, the next 48 h of notifications, missed check-ins and the composed craving alert.

        `alert_context` (pace, projected days left, next task) shapes the craving-alert copy.
        """
        user, settings = self._load(user_id)
        now = self._now()
        upcoming = self._triggers(user, settings, craving_windows, now, now + timedelta(hours=self.HORIZON_HOURS))
        upcoming = upcoming[: self.MAX_SCHEDULED]
        since = max(
            now - timedelta(hours=self.DUE_LOOKBACK_HOURS),
            settings.changed_at,
            active_since or now - timedelta(hours=self.DUE_LOOKBACK_HOURS),
        )
        return NotificationState(
            settings=self._settings_out(user, settings, craving_windows),
            upcoming=[self._notification(t, user, alert_context, now) for t in upcoming],
            due=self._due(user, settings, craving_windows, checkins, since, now),
            composed_craving_alert=self._preview(user, craving_windows, alert_context, now),
        )

    def fired(
        self,
        user_id: str,
        craving_windows: Sequence[CravingWindowSpec],
        since: datetime,
        alert_context: Optional[AlertContext] = None,
    ) -> list[ScheduledNotification]:
        """Notifications whose time came between `since` and now (for server-sent Web Push)."""
        user, settings = self._load(user_id)
        now = self._now()
        triggers = self._triggers(user, settings, craving_windows, since, now + timedelta(seconds=1))
        return [self._notification(t, user, alert_context, t.at) for t in triggers]

    def update(self, req: ScheduleRequest, craving_windows: Sequence[CravingWindowSpec]) -> NotificationSettingsOut:
        user, settings = self._load(req.user_id)
        if req.wake_time or req.sleep_time:
            wake = parse_hhmm(req.wake_time) if req.wake_time else user.wake_minute
            sleep = parse_hhmm(req.sleep_time) if req.sleep_time else user.sleep_minute
            if timeline.awake_minutes_per_day(wake, sleep) < self.MIN_AWAKE_HOURS * 60:
                raise InvalidInput(f"Your waking hours must span at least {self.MIN_AWAKE_HOURS} hours.")
            user.wake_minute, user.sleep_minute = wake, sleep

        mode = req.mode or settings.mode
        if req.windows is not None:
            settings.windows_json = json.dumps([w.model_dump() for w in self._validate_windows(req.windows)])
        if req.interval_hours is not None:
            settings.interval_hours = self._validate_interval(req.interval_hours)
        if mode == "windows" and not json.loads(settings.windows_json):
            raise InvalidInput("Add at least one check-in time window.")
        settings.mode = mode

        if req.intervention_enabled is not None:
            if req.intervention_enabled and not settings.intervention_enabled and not craving_windows:
                raise Conflict(self._blocked_reason(craving_windows) or "Craving times are not learned yet.")
            settings.intervention_enabled = req.intervention_enabled
        if req.learning_enabled is not None:
            settings.learning_enabled = req.learning_enabled
        settings.changed_at = self._now()
        self._session.commit()
        return self._settings_out(user, settings, craving_windows)

    # ---- switches ---------------------------------------------------------
    @staticmethod
    def _blocked_reason(windows: Sequence[CravingWindowSpec]) -> Optional[str]:
        if windows:
            return None
        return "Vapict hasn't found your craving times yet. Keep answering check-ins for a couple of days."

    # ---- validation ---------------------------------------------------------
    def _validate_windows(self, windows: Sequence[TimeWindow]) -> list[TimeWindow]:
        if not windows:
            raise InvalidInput("Add at least one check-in time window.")
        spans = sorted((parse_hhmm(w.start), parse_hhmm(w.end)) for w in windows)
        for start, end in spans:
            if end <= start:
                raise InvalidInput(f"A window must end after it starts ({fmt_hhmm(start)}–{fmt_hhmm(end)}).")
            if not self.MIN_WINDOW_MINUTES <= end - start <= self.MAX_WINDOW_MINUTES:
                raise InvalidInput("Each window must be between 15 minutes and 6 hours long.")
        for (_, a_end), (b_start, _) in zip(spans, spans[1:]):
            if b_start < a_end:
                raise InvalidInput("Check-in windows can't overlap.")
        return [TimeWindow(start=fmt_hhmm(s), end=fmt_hhmm(e)) for s, e in spans]

    @staticmethod
    def _validate_interval(hours: float) -> float:
        if round(hours * 2) != hours * 2:
            raise InvalidInput("Pick an interval in half-hour steps.")
        return hours

    # ---- trigger generation ------------------------------------------------
    def _triggers(
        self,
        user: User,
        settings: NotificationSettings,
        craving: Sequence[CravingWindowSpec],
        start: datetime,
        end: datetime,
    ) -> list[_Trigger]:
        learning, alerts = settings.learning_enabled, settings.intervention_enabled
        if not (learning or alerts):
            return []
        tz = zone(user.timezone)
        first_day = to_local(start, tz).date() - timedelta(days=1)
        last_day = to_local(end, tz).date()
        out: list[_Trigger] = []
        day = first_day
        while day <= last_day:
            if learning:
                if settings.mode == "windows":
                    out += self._window_day(day, tz, json.loads(settings.windows_json))
                else:
                    out += self._interval_day(day, tz, user, settings.interval_hours)
            if alerts:
                out += self._intervention_day(day, tz, craving, with_slip=not learning)
            day += timedelta(days=1)
        return sorted((t for t in out if start <= t.at < end), key=lambda t: t.at)

    @staticmethod
    def _window_day(day, tz, windows: list[dict]) -> list[_Trigger]:
        out = []
        for w in windows:
            a = timeline.at_local_minute(day, parse_hhmm(w["start"]), tz)
            b = timeline.at_local_minute(day, parse_hhmm(w["end"]), tz)
            out.append(_Trigger(b, "checkin", a, b))
        return out

    @staticmethod
    def _interval_day(day, tz, user: User, interval_h: float) -> list[_Trigger]:
        length = timeline.awake_minutes_per_day(user.wake_minute, user.sleep_minute)
        step = int(round(interval_h * 60))
        out, m = [], step
        while m <= length:
            a = timeline.at_local_minute(day, user.wake_minute + m - step, tz)
            b = timeline.at_local_minute(day, user.wake_minute + m, tz)
            out.append(_Trigger(b, "checkin", a, b))
            m += step
        tail_start = m - step
        if length - tail_start >= 30:  # cover the last stretch before bed
            a = timeline.at_local_minute(day, user.wake_minute + tail_start, tz)
            b = timeline.at_local_minute(day, user.wake_minute + length, tz)
            out.append(_Trigger(b, "checkin", a, b))
        return out

    def _intervention_day(self, day, tz, craving: Sequence[CravingWindowSpec], with_slip: bool) -> list[_Trigger]:
        out = []
        for w in craving:
            length = (w.end_minute - w.start_minute) % 1440 or 1440
            a = timeline.at_local_minute(day, w.start_minute, tz)
            b = timeline.at_local_minute(day, w.start_minute + length, tz)
            out.append(_Trigger(a - timedelta(minutes=self.ALERT_LEAD_MINUTES), "craving_alert", a, b))
            if with_slip:
                out.append(_Trigger(b, "slip_checkin", a, b))
        return out

    # ---- due (missed) check-ins --------------------------------------------
    def _due(self, user, settings, craving, checkins: Sequence[CheckinPoint], since: datetime, now: datetime) -> list[DuePrompt]:
        tz = zone(user.timezone)
        out = []
        for t in reversed(self._triggers(user, settings, craving, since, now)):
            if t.kind == "craving_alert" or t.period_start is None or t.period_end is None:
                continue
            span = (t.period_end - t.period_start).total_seconds() / 3600
            answered = sum(timeline.overlap_hours((c.start, c.end), (t.period_start, t.period_end)) for c in checkins)
            if span > 0 and answered / span >= 0.5:
                continue
            out.append(
                DuePrompt(
                    kind=t.kind,
                    at=iso_local(t.at, tz),
                    period_start=iso_local(t.period_start, tz),
                    period_end=iso_local(t.period_end, tz),
                    label=self._period_label(t, tz),
                )
            )
            if len(out) == 3:
                break
        return out

    # ---- presentation -------------------------------------------------------
    @staticmethod
    def _period_bounds(t: _Trigger, tz) -> tuple[str, str]:
        a, b = to_local(t.period_start, tz), to_local(t.period_end, tz)
        return fmt_clock(a.hour * 60 + a.minute), fmt_clock(b.hour * 60 + b.minute)

    def _period_label(self, t: _Trigger, tz) -> str:
        return " – ".join(self._period_bounds(t, tz))

    def _preview(
        self, user: User, craving: Sequence[CravingWindowSpec], ctx: Optional[AlertContext], now: datetime
    ) -> Optional[ComposedCravingAlert]:
        """The next peak-craving alert exactly as it would be sent (shown in-app even when alerts are off)."""
        if ctx is None:
            return None
        tz = zone(user.timezone)
        today = to_local(now, tz).date()
        nxt = [t for d in (today, today + timedelta(days=1)) for t in self._intervention_day(d, tz, craving, with_slip=False) if t.at >= now]
        if not nxt:
            return self._composer.compose(ctx)
        t = min(nxt, key=lambda x: x.at)
        return self._composer.compose(ctx, (t.at - now).total_seconds() / 3600)

    def _notification(self, t: _Trigger, user: User, ctx: Optional[AlertContext] = None, now: Optional[datetime] = None) -> ScheduledNotification:
        tz = zone(user.timezone)
        label = self._period_label(t, tz) if t.period_start else ""
        a, b = self._period_bounds(t, tz) if t.period_start else ("", "")
        next_todo_id = None
        if t.kind == "craving_alert" and ctx is not None:
            hours = ((t.at - now).total_seconds() / 3600) if now else 0.0
            composed = self._composer.compose(ctx, hours)
            title, body, category = composed.title, composed.body, "CRAVING_ALERT"
            next_todo_id = composed.next_todo_id
        elif t.kind == "craving_alert":
            title, body, category = (
                CravingAlertComposer.TITLE,
                f"Your {label} craving time has started. Don't vape: get up and do something else for 5 minutes.",
                "CRAVING_ALERT",
            )
        elif t.kind == "slip_checkin":
            title, body, category = (
                "Did you vape in your craving time?",
                f"Between {a} and {b}. Tap No or how much.",
                "VAPE_CHECKIN",
            )
        else:
            title, body, category = (
                "Did you puff?",
                f"Between {a} and {b}. Tap No or how much.",
                "VAPE_CHECKIN",
            )
        at_iso = iso_local(t.at, tz)
        return ScheduledNotification(
            # The text is part of the id: when the copy changes (new task, new pace) the app
            # sees a new notification and replaces the old one.
            id=zlib.crc32(f"{t.kind}:{t.at.isoformat()}:{body}".encode()) & 0x7FFFFFFF,
            kind=t.kind,
            category=category,
            at=at_iso,
            title=title,
            body=body,
            period_start=iso_local(t.period_start, tz),
            period_end=iso_local(t.period_end, tz),
            next_todo_id=next_todo_id,
        )

    def _settings_out(self, user: User, s: NotificationSettings, craving: Sequence[CravingWindowSpec]) -> NotificationSettingsOut:
        return NotificationSettingsOut(
            learning_enabled=s.learning_enabled,
            intervention_enabled=s.intervention_enabled,
            mode=s.mode,
            interval_hours=s.interval_hours,
            windows=[TimeWindow(**w) for w in json.loads(s.windows_json)],
            wake_time=fmt_hhmm(user.wake_minute),
            sleep_time=fmt_hhmm(user.sleep_minute),
            can_start_alerts=bool(craving),
            alerts_blocked_reason=self._blocked_reason(craving),
        )

    def _load(self, user_id: str) -> tuple[User, NotificationSettings]:
        user = self._session.get(User, user_id)
        if user is None:
            raise NotFound("No Vapict profile with that id. Set up a vape first.")
        settings = self._session.get(NotificationSettings, user_id)
        if settings is None:
            settings = NotificationSettings(user_id=user_id, changed_at=self._now())
            self._session.add(settings)
            self._session.flush()
        return user, settings
