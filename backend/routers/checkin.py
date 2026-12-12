from fastapi import APIRouter, Depends

from domain.craving_alert import CravingAlertComposer
from domain.taper_engine import TaperService
from domain.todo_service import TodoService
from routers.deps import Access, get_access, get_taper, get_todos
from schemas import CheckinRequest, CheckinResponse

router = APIRouter(prefix="/api", tags=["checkin"])


@router.post("/checkin", response_model=CheckinResponse)
def checkin(
    req: CheckinRequest,
    taper: TaperService = Depends(get_taper),
    todos: TodoService = Depends(get_todos),
    access: Access = Depends(get_access),
) -> CheckinResponse:
    """Log a "Did you puff?" answer. A "No" comes back with praise that points at the next task."""
    access(req.user_id)
    res = taper.log_checkin(req)
    if req.did_you_puff == "no":
        res = res.model_copy(update={"message": CravingAlertComposer().praise(todos.get_next_priority_todo(req.user_id))})
    return res
