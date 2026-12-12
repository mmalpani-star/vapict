from fastapi import APIRouter, Depends

from core.clock import Clock
from domain.craving_alert import AlertContext
from domain.notification_scheduler import NotificationPolicyService
from domain.taper_engine import TaperService
from domain.todo_service import TodoService
from ml.facade import AnalyticsFacade
from routers.deps import Access, get_access, get_analytics, get_clock, get_policy, get_taper, get_todos
from schemas import DashboardResponse, NewsFeed

router = APIRouter(prefix="/api", tags=["dashboard"])


@router.get("/dashboard/{user_id}", response_model=DashboardResponse)
def dashboard(
    user_id: str,
    taper: TaperService = Depends(get_taper),
    policy: NotificationPolicyService = Depends(get_policy),
    analytics: AnalyticsFacade = Depends(get_analytics),
    todos: TodoService = Depends(get_todos),
    clock: Clock = Depends(get_clock),
    access: Access = Depends(get_access),
) -> DashboardResponse:
    access(user_id)
    snap = taper.snapshot(user_id)
    status = taper.status(user_id)
    insights = analytics.evaluate(user_id)
    windows = analytics.craving_windows(user_id)
    alert_context = AlertContext(
        is_overusing=status.pace.has_data and status.pace.status == "overusing",
        days_left=insights.forecast.days_left if status.pace.has_data else None,
        target_days=status.device.target_days,
        todo=todos.get_next_priority_todo(user_id),
    )
    notifications = policy.state(user_id, windows, snap.checkins, snap.device_started_at, alert_context)
    return DashboardResponse(
        user_id=user_id,
        timezone=snap.tz_name,
        generated_at=clock().isoformat(timespec="seconds") + "Z",
        taper=status,
        notifications=notifications,
        insights=insights,
        todos=todos.list_todos(user_id),
    )


@router.get("/news/{user_id}", response_model=NewsFeed)
def news(user_id: str, analytics: AnalyticsFacade = Depends(get_analytics), access: Access = Depends(get_access)) -> NewsFeed:
    access(user_id)
    return analytics.news_feed(user_id)
