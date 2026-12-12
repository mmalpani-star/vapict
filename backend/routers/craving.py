from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from core.clock import Clock
from core.database import get_session
from domain.craving_feedback import CravingFeedbackService
from routers.deps import Access, get_access, get_clock
from schemas import CravingFeedbackRequest

router = APIRouter(prefix="/api/craving", tags=["craving"])


@router.post("/feedback", status_code=204)
def feedback(
    req: CravingFeedbackRequest,
    session: Session = Depends(get_session),
    clock: Clock = Depends(get_clock),
    access: Access = Depends(get_access),
) -> Response:
    """"Was this a craving time for you?" The craving model uses the answer on its next fit."""
    access(req.user_id)
    CravingFeedbackService(session, clock).record(req)
    return Response(status_code=204)
