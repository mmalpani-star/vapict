from fastapi import APIRouter, Depends

from domain.notification_scheduler import NotificationPolicyService
from ml.facade import AnalyticsFacade
from routers.deps import Access, get_access, get_analytics, get_policy
from schemas import NotificationSettingsOut, ScheduleRequest

router = APIRouter(prefix="/api", tags=["schedule"])


@router.post("/schedule", response_model=NotificationSettingsOut)
def schedule(
    req: ScheduleRequest,
    policy: NotificationPolicyService = Depends(get_policy),
    analytics: AnalyticsFacade = Depends(get_analytics),
    access: Access = Depends(get_access),
) -> NotificationSettingsOut:
    """Update the check-in schedule and the two notification switches."""
    access(req.user_id)
    return policy.update(req, analytics.craving_windows(req.user_id))
