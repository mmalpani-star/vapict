"""TodoService: the user's own tasks, used to redirect attention during cravings.

A craving alert that names something you actually need to do ("Finish problem
set 4, due 8 PM, or else I lose 2 hours of sleep") gives the urge somewhere to
go (cognitive redirection) and makes the cost of drifting concrete (loss
aversion). This service owns persistence and ordering; the notification policy
only asks it for the next task.
"""
from __future__ import annotations

import re
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from core.clock import Clock, utcnow
from core.database import TodoItem, User
from domain.errors import InvalidInput, NotFound
from schemas import TodoOut

STARTER_TODOS: tuple[tuple[str, str, str], ...] = (
    ("Finish problem set 4", "8:00 PM", "lose 2 hours of sleep tonight"),
    ("Send the project update email", "Tonight before midnight", "keep the team waiting a whole day"),
)

_WORD_TIMES = {
    "noon": 12 * 60,
    "midday": 12 * 60,
    "midnight": 24 * 60 - 1,
    "morning": 10 * 60,
    "lunch": 12 * 60 + 30,
    "afternoon": 15 * 60,
    "evening": 19 * 60,
    "tonight": 22 * 60,
    "night": 22 * 60,
    "bed": 23 * 60,
}
_CLOCK_RE = re.compile(r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?", re.IGNORECASE)


def deadline_rank(deadline: Optional[str]) -> Optional[int]:
    """Best-effort minutes-from-today for a free-text deadline (smaller = sooner).

    "8:00 PM" -> 1200, "20:30" -> 1230, "Tonight before midnight" -> 1439,
    "tomorrow 9am" -> 1440 + 540. Returns None when nothing time-like is found.
    """
    if not deadline:
        return None
    text = deadline.lower()
    day = 1440 if "tomorrow" in text else 0
    m = _CLOCK_RE.search(text)
    if m and (m.group(3) or m.group(2)):  # "8 PM" / "20:30"; a bare "8" is too ambiguous
        hour, minute = int(m.group(1)), int(m.group(2) or 0)
        suffix = (m.group(3) or "").replace(".", "")
        if suffix == "pm" and hour < 12:
            hour += 12
        elif suffix == "am" and hour == 12:
            hour = 0
        if hour <= 24 and minute < 60:
            return day + min(hour * 60 + minute, 1439)
    # "Tonight before midnight" -> the latest word wins (midnight, not tonight)
    hits = [v for k, v in _WORD_TIMES.items() if k in text]
    if hits:
        return day + max(hits)
    return day + 1439 if day else None


class TodoService:
    MAX_OPEN = 50

    def __init__(self, session: Session, clock: Clock = utcnow):
        self._session = session
        self._now = clock

    # ---- queries --------------------------------------------------------------
    def list_todos(self, user_id: str) -> list[TodoOut]:
        """Incomplete first, by earliest deadline (unparseable, then none, last), then oldest."""
        return [self._out(t) for t in self._sorted(user_id)]

    def get_next_priority_todo(self, user_id: str) -> Optional[TodoOut]:
        for t in self._sorted(user_id):
            if not t.completed:
                return self._out(t)
        return None

    # ---- commands -------------------------------------------------------------
    def create_todo(self, user_id: str, title: str, deadline: str, consequence: str) -> TodoOut:
        """Title, deadline and consequence are all required: the alert needs every part."""
        self._require_user(user_id)
        title, deadline, consequence = _clean(title), _clean(deadline), _clean_consequence(consequence)
        if not title:
            raise InvalidInput("Give the task a name.")
        if not deadline:
            raise InvalidInput("Add a deadline, e.g. 8:00 PM.")
        if not consequence:
            raise InvalidInput("Add what happens if you miss it, e.g. lose marks.")
        open_count = sum(1 for t in self._rows(user_id) if not t.completed)
        if open_count >= self.MAX_OPEN:
            raise InvalidInput(f"You already have {self.MAX_OPEN} open tasks. Finish or delete one first.")
        item = TodoItem(user_id=user_id, title=title, deadline=deadline, consequence=consequence, created_at=self._now())
        self._session.add(item)
        self._session.commit()
        return self._out(item)

    def toggle_todo(self, user_id: str, todo_id: int, completed: Optional[bool] = None) -> TodoOut:
        item = self._get(user_id, todo_id)
        item.completed = (not item.completed) if completed is None else completed
        item.completed_at = self._now() if item.completed else None
        self._session.commit()
        return self._out(item)

    def delete_todo(self, user_id: str, todo_id: int) -> None:
        self._session.delete(self._get(user_id, todo_id))
        self._session.commit()

    def seed_starter_todos(self, user_id: str) -> None:
        """Two example tasks for a brand-new profile, so the alert preview works straight away."""
        if self._rows(user_id):
            return
        now = self._now()
        for title, deadline, consequence in STARTER_TODOS:
            self._session.add(TodoItem(user_id=user_id, title=title, deadline=deadline, consequence=consequence, created_at=now))
        self._session.commit()

    # ---- internals ------------------------------------------------------------
    def _rows(self, user_id: str) -> list[TodoItem]:
        return list(self._session.scalars(select(TodoItem).where(TodoItem.user_id == user_id)))

    def _sorted(self, user_id: str) -> list[TodoItem]:
        def key(t: TodoItem):
            rank = deadline_rank(t.deadline)
            bucket = 0 if rank is not None else (1 if t.deadline else 2)
            return (t.completed, bucket, rank or 0, t.created_at, t.id)

        return sorted(self._rows(user_id), key=key)

    def _get(self, user_id: str, todo_id: int) -> TodoItem:
        item = self._session.get(TodoItem, todo_id)
        if item is None or item.user_id != user_id:
            raise NotFound("That task doesn't exist.")
        return item

    def _require_user(self, user_id: str) -> None:
        if self._session.get(User, user_id) is None:
            raise NotFound("No Vapict profile with that id. Set up a vape first.")

    @staticmethod
    def _out(t: TodoItem) -> TodoOut:
        return TodoOut(
            id=t.id,
            title=t.title,
            deadline=t.deadline,
            consequence=t.consequence,
            completed=t.completed,
            created_at=t.created_at.isoformat(timespec="seconds") + "Z",
        )


def _clean(text: Optional[str]) -> Optional[str]:
    if text is None:
        return None
    text = " ".join(text.split())
    return text or None


def _clean_consequence(text: Optional[str]) -> Optional[str]:
    """Store "I lose sleep", not "or else I lose sleep." (the alert adds its own wording)."""
    text = _clean(text)
    if not text:
        return None
    text = re.sub(r"^(or else|otherwise|else)\b[\s,:]*", "", text, flags=re.IGNORECASE)
    return text.rstrip(" .!;,") or None
