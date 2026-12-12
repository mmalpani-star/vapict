"""PushService: server-sent Web Push, so notifications arrive even when Vapict is closed.

Laptop browsers (Chrome, Edge, Firefox, Safari) and the iPhone Home Screen web app
each register a push subscription. `tick()` runs every few minutes (an outside
scheduler calls POST /api/push/tick) and sends each device what came due since the
last run:

- a craving alert while the user is inside a learned craving window (once per window);
- the latest "Did you puff?" check-in (older missed ones are skipped, not stacked).

The plan is the same one the app shows (NotificationPolicyService), so push and the
in-app list never disagree. Each subscription remembers which notifications it was
already sent, which makes `tick()` safe to call as often as you like.
"""
from __future__ import annotations

import json
import logging
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Callable, Optional, Protocol

from sqlalchemy.orm import Session

from core.clock import Clock, to_utc_naive, utcnow
from core.config import VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, VAPID_SUBJECT
from core.database import PushSubscription, User
from domain.craving_alert import AlertContext, CravingAlertComposer
from domain.errors import Conflict, InvalidInput, NotFound
from domain.notification_scheduler import NotificationPolicyService
from domain.taper_engine import TaperService
from domain.todo_service import TodoService
from schemas import ScheduledNotification

log = logging.getLogger(__name__)


class PushSender(Protocol):
    def __call__(self, sub: PushSubscription, payload: dict) -> str:
        """Deliver one push. Returns "ok", "gone" (subscription expired) or "error"."""


def webpush_sender(sub: PushSubscription, payload: dict) -> str:
    from pywebpush import WebPushException, webpush

    try:
        webpush(
            subscription_info={"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
            data=json.dumps(payload),
            vapid_private_key=VAPID_PRIVATE_KEY,
            vapid_claims={"sub": VAPID_SUBJECT},
            ttl=3600,
            headers={"Urgency": "high"},
            timeout=10,
        )
        return "ok"
    except WebPushException as e:
        code = getattr(e.response, "status_code", None)
        if code in (404, 410):
            return "gone"
        log.warning("push failed (%s): %s", code, e)
        return "error"
    except Exception as e:  # network trouble: try again next tick
        log.warning("push failed: %s", e)
        return "error"


def alert_context_for(user_id: str, taper: TaperService, analytics, todos: TodoService) -> Optional[AlertContext]:
    """Pace, projected days left and the next task: what the craving alert says."""
    status = taper.status(user_id)
    if status is None:
        return None
    insights = analytics.evaluate(user_id)
    return AlertContext(
        is_overusing=status.pace.has_data and status.pace.status == "overusing",
        days_left=insights.forecast.days_left if status.pace.has_data else None,
        target_days=status.device.target_days,
        todo=todos.get_next_priority_todo(user_id),
    )


def configured() -> bool:
    return bool(VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY)


class PushService:
    LOOKBACK_HOURS = 3  # a late tick still sends what came due in this span
    KEEP_SENT = 60

    def __init__(
        self,
        session: Session,
        clock: Clock = utcnow,
        sender: PushSender = webpush_sender,
        analytics_factory: Optional[Callable[[TaperService], object]] = None,
    ):
        self._session = session
        self._now = clock
        self._send = sender
        self._taper = TaperService(session, clock)
        self._todos = TodoService(session, clock)
        self._policy = NotificationPolicyService(session, clock)
        if analytics_factory is None:
            from ml.facade import AnalyticsFacade

            analytics_factory = lambda taper: AnalyticsFacade(session, taper)  # noqa: E731
        self._analytics = analytics_factory(self._taper)

    # ---- subscriptions ----------------------------------------------------------
    def subscribe(self, user_id: str, endpoint: str, p256dh: str, auth: str) -> int:
        if not endpoint.startswith("https://"):
            raise InvalidInput("That push subscription isn't valid.")
        if self._session.get(User, user_id) is None:
            raise NotFound("No Vapict profile with that id. Set up a vape first.")
        row = self._session.get(PushSubscription, endpoint)
        if row is None:
            row = PushSubscription(endpoint=endpoint, user_id=user_id, p256dh=p256dh, auth=auth, created_at=self._now())
            self._session.add(row)
        elif row.user_id != user_id:
            # same browser, different profile (logged into another account): start fresh
            row.user_id, row.created_at, row.sent_json = user_id, self._now(), "[]"
        row.p256dh, row.auth = p256dh, auth
        self._session.commit()
        return self._session.query(PushSubscription).filter_by(user_id=user_id).count()

    def unsubscribe(self, endpoint: str) -> None:
        row = self._session.get(PushSubscription, endpoint)
        if row is not None:
            self._session.delete(row)
            self._session.commit()

    def devices(self, user_id: str) -> int:
        return self._session.query(PushSubscription).filter_by(user_id=user_id).count()

    # ---- sending -----------------------------------------------------------------
    def send_test(self, user_id: str) -> int:
        """Push the craving alert as it would read right now to every device of this profile."""
        subs = self._session.query(PushSubscription).filter_by(user_id=user_id).all()
        if not subs:
            raise Conflict("This device isn't set up for notifications yet. Turn them on first.")
        ctx = alert_context_for(user_id, self._taper, self._analytics, self._todos)
        composed = CravingAlertComposer().compose(ctx) if ctx else None
        payload = {
            "title": "Test · " + (composed.title if composed else CravingAlertComposer.TITLE),
            "body": composed.body if composed else "Notifications work. Vapict will reach you here.",
            "tag": "vapict-test",
            "data": {"kind": "craving_alert", "category": "CRAVING_ALERT", "next_todo_id": composed.next_todo_id if composed else None},
        }
        ok = 0
        for sub in subs:
            ok += self._deliver(sub, payload) == "ok"
        self._session.commit()
        return ok

    def tick(self) -> dict:
        now = self._now()
        by_user: dict[str, list[PushSubscription]] = defaultdict(list)
        for sub in self._session.query(PushSubscription).all():
            by_user[sub.user_id].append(sub)
        sent = 0
        for user_id, subs in by_user.items():
            try:
                sent += self._tick_user(user_id, subs, now)
            except Exception:  # one broken profile must not stop everyone else's notifications
                self._session.rollback()
                log.exception("push tick failed for a profile")
        self._session.commit()
        return {"profiles": len(by_user), "sent": sent}

    def _tick_user(self, user_id: str, subs: list[PushSubscription], now: datetime) -> int:
        windows = self._analytics.craving_windows(user_id)
        ctx = alert_context_for(user_id, self._taper, self._analytics, self._todos)
        notes = self._policy.fired(user_id, windows, now - timedelta(hours=self.LOOKBACK_HOURS), ctx)
        sent = 0
        for sub in subs:
            done = json.loads(sub.sent_json or "[]")
            fresh = [n for n in notes if self._key(n) not in done]
            alerts = [n for n in fresh if n.kind == "craving_alert" and _utc(n.period_end) > now]
            checkins = [n for n in fresh if n.kind != "craving_alert" and _utc(n.at) >= sub.created_at]
            for n in alerts[-1:] + checkins[-1:]:
                result = self._deliver(sub, self._payload(n))
                if result == "gone":
                    break
                sent += result == "ok"
            if self._session.get(PushSubscription, sub.endpoint) is not None:
                sub.sent_json = json.dumps((done + [self._key(n) for n in fresh])[-self.KEEP_SENT :])
        return sent

    def _deliver(self, sub: PushSubscription, payload: dict) -> str:
        result = self._send(sub, payload)
        if result == "gone":
            self._session.delete(sub)
            self._session.flush()
        return result

    @staticmethod
    def _key(n: ScheduledNotification) -> str:
        return f"{n.kind}@{n.at}"

    @staticmethod
    def _payload(n: ScheduledNotification) -> dict:
        return {
            "title": n.title,
            "body": n.body,
            "tag": f"vapict-{n.kind}",
            "data": {
                "kind": n.kind,
                "category": n.category,
                "period_start": n.period_start,
                "period_end": n.period_end,
                "next_todo_id": n.next_todo_id,
            },
        }


def _utc(iso: Optional[str]) -> datetime:
    """Local ISO time with offset -> naive UTC (how the database stores times)."""
    return to_utc_naive(datetime.fromisoformat(iso)) if iso else datetime.max
