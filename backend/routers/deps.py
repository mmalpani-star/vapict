"""Dependency providers: one session per request, services built on top of it."""
from __future__ import annotations

from typing import Optional

from fastapi import Depends, Header
from sqlalchemy.orm import Session

from core.clock import Clock, utcnow
from core.database import get_session
from domain.auth_service import AuthService
from domain.notification_scheduler import NotificationPolicyService
from domain.taper_engine import TaperService
from domain.todo_service import TodoService
from ml.facade import AnalyticsFacade


def get_clock() -> Clock:
    return utcnow


def get_taper(session: Session = Depends(get_session), clock: Clock = Depends(get_clock)) -> TaperService:
    return TaperService(session, clock)


def get_policy(session: Session = Depends(get_session), clock: Clock = Depends(get_clock)) -> NotificationPolicyService:
    return NotificationPolicyService(session, clock)


def get_todos(session: Session = Depends(get_session), clock: Clock = Depends(get_clock)) -> TodoService:
    return TodoService(session, clock)


def get_analytics(session: Session = Depends(get_session), taper: TaperService = Depends(get_taper)) -> AnalyticsFacade:
    return AnalyticsFacade(session, taper)


def get_auth(session: Session = Depends(get_session), clock: Clock = Depends(get_clock)) -> AuthService:
    return AuthService(session, clock)


def bearer_token(authorization: Optional[str] = Header(None)) -> Optional[str]:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip() or None
    return None


class Access:
    """Call `access(user_id)` in a route: profiles with an account need that account's token."""

    def __init__(self, auth: AuthService, token: Optional[str]):
        self._auth, self._token = auth, token

    def __call__(self, user_id: str) -> str:
        self._auth.require_access(user_id, self._token)
        return user_id


def get_access(auth: AuthService = Depends(get_auth), token: Optional[str] = Depends(bearer_token)) -> Access:
    return Access(auth, token)
