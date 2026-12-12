from fastapi import APIRouter, Depends

from domain.taper_engine import TaperService
from domain.todo_service import TodoService
from routers.deps import Access, get_access, get_taper, get_todos
from schemas import PresetOut, StartDeviceRequest, TaperStatus

router = APIRouter(prefix="/api/device", tags=["device"])


@router.get("/presets", response_model=list[PresetOut])
def presets() -> list[PresetOut]:
    return TaperService.presets()


@router.post("/start", response_model=TaperStatus)
def start(
    req: StartDeviceRequest,
    taper: TaperService = Depends(get_taper),
    todos: TodoService = Depends(get_todos),
    access: Access = Depends(get_access),
) -> TaperStatus:
    """Configure a new vape (preset or custom rated puffs) and its taper target."""
    access(req.user_id)
    new_profile = not taper.has_profile(req.user_id)
    status = taper.start_device(req)
    if new_profile:
        todos.seed_starter_todos(req.user_id)  # example tasks so the craving-alert preview works at once
    return status
