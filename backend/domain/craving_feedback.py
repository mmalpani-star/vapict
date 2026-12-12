"""CravingFeedbackService: stores "was this predicted craving time right?" answers.

The craving model (RelapseWindowDetector) reads them back on every fit, so each
answer immediately changes which craving times survive.
"""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy.orm import Session

from core.clock import Clock, local_naive, utcnow, zone
from core.database import CravingFeedback, User
from domain.errors import InvalidInput, NotFound
from schemas import CravingFeedbackRequest


class CravingFeedbackService:
    MAX_AGE_DAYS = 2

    def __init__(self, session: Session, clock: Clock = utcnow):
        self._session = session
        self._now = clock

    def record(self, req: CravingFeedbackRequest) -> None:
        user = self._session.get(User, req.user_id)
        if user is None:
            raise NotFound("No Vapict profile with that id. Set up a vape first.")
        today = local_naive(self._now(), zone(user.timezone)).date()
        if not timedelta(0) <= today - req.day <= timedelta(days=self.MAX_AGE_DAYS):
            raise InvalidInput("You can only answer about the last couple of days.")
        if req.start_minute == req.end_minute:
            raise InvalidInput("That craving time has no length.")
        row = (
            self._session.query(CravingFeedback)
            .filter_by(user_id=user.id, day=req.day, start_minute=req.start_minute)
            .one_or_none()
        )
        if row is None:
            row = CravingFeedback(user_id=user.id, day=req.day, start_minute=req.start_minute, created_at=self._now())
            self._session.add(row)
        row.end_minute, row.accurate = req.end_minute, req.accurate  # answering again changes your answer
        self._session.commit()
