import hmac
from typing import Optional

from fastapi import APIRouter, Depends, Header
from sqlalchemy.orm import Session

from core.config import ADMIN_KEY
from core.database import get_session
from domain.errors import NotFound, Unauthorized
from domain.test_profile import create_test_profile, delete_profile
from ml.facade import AnalyticsFacade
from schemas import SeedProfileOut, SeedProfileRequest

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _require_admin(key: Optional[str]) -> None:
    if not ADMIN_KEY:
        raise NotFound("Not found.")
    if not key or not hmac.compare_digest(key, ADMIN_KEY):
        raise Unauthorized("Wrong admin key.")


@router.post("/test-profile", response_model=SeedProfileOut)
def test_profile(
    req: SeedProfileRequest,
    session: Session = Depends(get_session),
    x_admin_key: Optional[str] = Header(None),
) -> SeedProfileOut:
    """Make a login whose learned craving time starts in a few minutes (for testing notifications)."""
    _require_admin(x_admin_key)
    return create_test_profile(session, req, lambda taper: AnalyticsFacade(session, taper))


@router.delete("/profile/{username}")
def remove_profile(username: str, session: Session = Depends(get_session), x_admin_key: Optional[str] = Header(None)) -> dict:
    """Delete a login and all of its data (check-ins, vapes, tasks, notification devices)."""
    _require_admin(x_admin_key)
    return {"deleted": username.lower(), "rows": delete_profile(session, username)}
