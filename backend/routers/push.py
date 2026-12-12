from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from core.clock import Clock
from core.config import VAPID_PUBLIC_KEY
from core.database import get_session
from domain import push_service
from domain.errors import Conflict
from domain.push_service import PushService
from routers.deps import Access, get_access, get_clock
from schemas import PushConfig, PushResult, PushSubscribeRequest, PushUnsubscribeRequest, PushUserRequest

router = APIRouter(prefix="/api/push", tags=["push"])


def get_push(session: Session = Depends(get_session), clock: Clock = Depends(get_clock)) -> PushService:
    return PushService(session, clock)


def _require_configured() -> None:
    if not push_service.configured():
        raise Conflict("Push notifications aren't set up on this server.")


@router.get("/config", response_model=PushConfig)
def config() -> PushConfig:
    """The VAPID public key browsers need to subscribe."""
    return PushConfig(enabled=push_service.configured(), public_key=VAPID_PUBLIC_KEY or None)


@router.post("/subscribe", response_model=PushResult)
def subscribe(req: PushSubscribeRequest, push: PushService = Depends(get_push), access: Access = Depends(get_access)) -> PushResult:
    """Register this browser / phone for notifications on this profile."""
    _require_configured()
    access(req.user_id)
    return PushResult(devices=push.subscribe(req.user_id, req.endpoint, req.keys.p256dh, req.keys.auth))


@router.post("/unsubscribe", status_code=204)
def unsubscribe(req: PushUnsubscribeRequest, push: PushService = Depends(get_push)) -> None:
    push.unsubscribe(req.endpoint)


@router.post("/test", response_model=PushResult)
def test(req: PushUserRequest, push: PushService = Depends(get_push), access: Access = Depends(get_access)) -> PushResult:
    """Send the craving alert as it reads right now to every device on this profile."""
    _require_configured()
    access(req.user_id)
    return PushResult(devices=push.send_test(req.user_id))


@router.api_route("/tick", methods=["GET", "POST"])
def tick(push: PushService = Depends(get_push)) -> dict:
    """Send whatever came due. Called every few minutes by a scheduler; safe to call any time."""
    if not push_service.configured():
        return {"profiles": 0, "sent": 0, "configured": False}
    return push.tick()
