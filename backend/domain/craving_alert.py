"""CravingAlertComposer: the two messages that steer a craving toward real work.

Craving alert (sent DURING a learned craving time):
  going too fast  "Don't vape. At this rate your vape runs out in 2 days.
                   Focus on Finish problem set 4, due 8:00 PM, or you'll lose 2 hours of sleep."
  on pace         "Don't vape. You're on track for your 7-day goal.
                   Focus on Finish problem set 4, due 8:00 PM, or you'll lose 2 hours of sleep."
  no open task    the warning, plus "Get up, drink some water and wait 5 minutes."

Praise (after answering "No, I didn't puff"):
  "Good! Focus on Finish problem set 4, due 8:00 PM, so you don't lose 2 hours of sleep."

Consequences are stored as the user typed them ("I lose marks"); a leading
"I" / "I'll" / "or else" is dropped so they fit "or you'll ..." and "so you don't ...".
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional

from schemas import ComposedCravingAlert, TodoOut


@dataclass(frozen=True)
class AlertContext:
    is_overusing: bool
    days_left: Optional[float]  # projected days until empty, as of now
    target_days: float
    todo: Optional[TodoOut]


def _num(x: float) -> str:
    return f"{x:g}"


def _days_phrase(days: float) -> str:
    if days < 1:
        return "less than a day"
    r = round(days * 2) / 2
    return f"{_num(r)} day" if r == 1 else f"{_num(r)} days"


_LOWER_FIRST = {"tonight", "today", "tomorrow", "this", "before", "by", "end", "next", "in", "after"}


def deadline_text(text: str) -> str:
    """"Tonight before midnight" reads as "due tonight before midnight"; "Friday" keeps its capital."""
    first = text.split(" ", 1)[0]
    return text[0].lower() + text[1:] if first.lower() in _LOWER_FIRST else text


_LEAD = re.compile(r"^(or else|or|else)\s+", re.I)
_PRONOUN = re.compile(r"^(i will|i'll|i’ll|you will|you'll|you’ll|i|you)\s+", re.I)
_IM = re.compile(r"^(i'm|i’m|i am|you're|you’re|you are)\s+", re.I)


def consequence_verb(text: str) -> str:
    """"I lose marks" -> "lose marks"; "I'm late" -> "be late"; fits after "you'll" / "you don't"."""
    t = _LEAD.sub("", text.strip()).rstrip(" .!;,")
    if _IM.match(t):
        return "be " + _IM.sub("", t)
    return _PRONOUN.sub("", t)


def _task(t: TodoOut) -> str:
    s = t.title.rstrip(" .!")
    if t.deadline:
        s += f", due {deadline_text(t.deadline)}"
    return s


class CravingAlertComposer:
    TITLE = "Craving time: don't vape"
    PRAISE_TITLE = "Good! No puffs."

    @staticmethod
    def days_left_at(ctx: AlertContext, hours_from_now: float) -> Optional[float]:
        """Days left as of when the alert fires (the vape keeps burning until then)."""
        if ctx.days_left is None:
            return None
        return max(0.0, round((ctx.days_left - hours_from_now / 24) * 2) / 2)

    def compose(self, ctx: AlertContext, hours_from_now: float = 0.0) -> ComposedCravingAlert:
        days_left = self.days_left_at(ctx, hours_from_now)
        overusing = ctx.is_overusing and days_left is not None
        if overusing:
            warning = f"Don't vape. At this rate your vape runs out in {_days_phrase(days_left)}."
        else:
            warning = f"Don't vape. You're on track for your {_num(round(ctx.target_days, 1))}-day goal."

        t = ctx.todo
        consequence = consequence_verb(t.consequence) if t and t.consequence else None
        if t is not None:
            focus = f"Focus on {_task(t)}"
            focus += f", or you'll {consequence}." if consequence else "."
            body = f"{warning} {focus}"
        else:
            body = f"{warning} Get up, drink some water and wait 5 minutes. The urge will pass."

        return ComposedCravingAlert(
            title=self.TITLE,
            body=body,
            warning=warning,
            consequence=consequence,
            next_todo_id=t.id if t else None,
            is_overusing=overusing,
            projected_days_left=days_left,
            target_days=ctx.target_days,
        )

    def praise(self, todo: Optional[TodoOut]) -> str:
        """Shown after a "No" answer: keep the momentum and point at the next task."""
        if todo is None:
            return "Good! That's one more craving beaten. Add a task so Vapict can point you at it next time."
        body = f"Good! Focus on {_task(todo)}"
        if todo.consequence:
            verb = consequence_verb(todo.consequence)
            body += f", so you aren't {verb[3:]}" if verb.startswith("be ") else f", so you don't {verb}"
        return body + "."
