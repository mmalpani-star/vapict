"""Pydantic DTOs at the HTTP boundary.

Requests are validated here; responses are frozen (immutable) models so services
hand routers finished, read-only data and nothing leaks from the ORM or ML layers.
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

UserId = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
_HHMM_RE = r"^([01]\d|2[0-3]):[0-5]\d$"
HHMM = Field(pattern=_HHMM_RE)

PaceStatus = Literal["on_pace", "overusing"]


class Frozen(BaseModel):
    model_config = ConfigDict(frozen=True)


# --------------------------------------------------------------------------- #
# Requests
# --------------------------------------------------------------------------- #
class StartDeviceRequest(BaseModel):
    user_id: str = UserId
    preset: str = Field(description="Preset key, or 'custom' with rated_puffs")
    rated_puffs: Optional[int] = Field(None, ge=50, le=100_000)
    nicotine_pct: Optional[float] = Field(None, ge=0, le=10)
    eliquid_ml: Optional[float] = Field(None, gt=0, le=100)
    baseline_days: float = Field(ge=0.5, le=60, description="How many days one vape lasts you today")
    target_days: Optional[float] = Field(None, ge=0.5, le=120, description="How long you want this one to last")
    goal_days: Optional[int] = Field(None, ge=3, le=120)
    years_vaping: Optional[float] = Field(None, ge=0, le=60)
    timezone: Optional[str] = Field(None, max_length=64)
    previous_vape: Optional[Literal["empty", "not_empty"]] = Field(
        None, description="If replacing a vape: did the old one run out?"
    )


class CheckinRequest(BaseModel):
    user_id: str = UserId
    did_you_puff: Literal["yes", "no"]
    puffs_taken: int = Field(0, ge=0, le=500)
    timestamp: Optional[datetime] = None
    period_start: Optional[datetime] = None
    period_end: Optional[datetime] = None
    estimated: bool = Field(False, description="True when picked from a range (e.g. 'Yes (1-5)')")
    source: Literal["notification", "in_app", "craving_alert"] = "in_app"
    client_ref: Optional[str] = Field(None, max_length=64, description="Idempotency key for offline retries")

    @model_validator(mode="after")
    def _consistent(self) -> "CheckinRequest":
        if self.did_you_puff == "no" and self.puffs_taken:
            raise ValueError("puffs_taken must be 0 when did_you_puff is 'no'")
        if self.did_you_puff == "yes" and self.puffs_taken < 1:
            raise ValueError("puffs_taken must be at least 1 when did_you_puff is 'yes'")
        return self


class TimeWindow(BaseModel):
    start: str = HHMM
    end: str = HHMM


class ScheduleRequest(BaseModel):
    user_id: str = UserId
    learning_enabled: Optional[bool] = Field(None, description="Phase 1: 'Did you puff?' check-ins on/off")
    intervention_enabled: Optional[bool] = Field(None, description="Phase 2: alerts 15 min before craving windows on/off")
    mode: Optional[Literal["interval", "windows"]] = None
    interval_hours: Optional[float] = Field(None, ge=0.5, le=8)
    windows: Optional[list[TimeWindow]] = Field(None, max_length=6)
    wake_time: Optional[str] = Field(None, pattern=_HHMM_RE)
    sleep_time: Optional[str] = Field(None, pattern=_HHMM_RE)


# --------------------------------------------------------------------------- #
# Taper / device
# --------------------------------------------------------------------------- #
class PresetOut(Frozen):
    key: str
    label: str
    rated_puffs: int
    nicotine_pct: float
    eliquid_ml: Optional[float]
    description: str


class DeviceOut(Frozen):
    id: int
    preset_key: str
    label: str
    rated_puffs: int
    nicotine_pct: float
    eliquid_ml: Optional[float]
    baseline_days: float
    target_days: float
    started_at: str
    target_end_at: str
    day_number: int
    days_elapsed: float


class UsageOut(Frozen):
    capacity_puffs: float
    capacity_source: Literal["box", "your_estimate", "last_vapes"]
    logged_puffs: int
    estimated_used: float
    remaining_puffs: float
    remaining_pct: float
    today_logged: int
    today_estimated: float
    daily_rate: float
    daily_budget: float
    budget_left_today: float


class PaceOut(Frozen):
    status: PaceStatus
    has_data: bool
    projected_total_days: float
    days_left_at_pace: float
    target_days_left: float
    empty_at_pace: str


class LearningOut(Frozen):
    checkins: int
    covered_hours: float
    confidence: Literal["none", "low", "medium", "high"]
    last_checkin_at: Optional[str]


class VapeHistoryItem(Frozen):
    label: str
    started_at: str
    days_lasted: float
    target_days: float
    ran_out: bool
    reached_target: bool


class LadderOut(Frozen):
    baseline_days: float
    current_target_days: float
    goal_days: int
    steps: list[float]
    next_target_days: float


class DayResult(Frozen):
    """One local day: estimated puffs against that day's limit."""

    date: str
    puffs: float
    limit: float
    success: Optional[bool]  # None = today, still in progress
    checkins: int


class TaperStatus(Frozen):
    device: DeviceOut
    usage: UsageOut
    pace: PaceOut
    learning: LearningOut
    ladder: LadderOut
    history: list[VapeHistoryItem]
    finished_estimate: bool
    days: list[DayResult] = []
    successful_days: int = 0
    tracked_days: int = 0
    streak: int = 0


class CheckinOut(Frozen):
    id: int
    period_start: str
    period_end: str
    did_puff: bool
    puffs_taken: int
    estimated: bool
    source: str


class CheckinResponse(Frozen):
    checkin: CheckinOut
    duplicate: bool
    status: TaperStatus
    message: Optional[str] = Field(None, description="Praise + next task after a 'No' answer")


# --------------------------------------------------------------------------- #
# Notifications
# --------------------------------------------------------------------------- #
class NotificationSettingsOut(Frozen):
    learning_enabled: bool
    intervention_enabled: bool
    mode: Literal["interval", "windows"]
    interval_hours: float
    windows: list[TimeWindow]
    wake_time: str
    sleep_time: str
    can_start_alerts: bool
    alerts_blocked_reason: Optional[str]


class ScheduledNotification(Frozen):
    id: int
    kind: Literal["checkin", "craving_alert", "slip_checkin"]
    category: Literal["VAPE_CHECKIN", "CRAVING_ALERT"]
    at: str
    title: str
    body: str
    period_start: Optional[str]
    period_end: Optional[str]
    next_todo_id: Optional[int] = None  # craving alerts: the task "Mark Task Done" completes


class ComposedCravingAlert(Frozen):
    """The exact copy of the next peak-craving alert (also used for the in-app preview)."""

    title: str
    body: str
    warning: str = Field(description="The 'Don't vape...' sentence, highlighted in the app")
    consequence: Optional[str] = Field(None, description="What the user loses, highlighted in the app")
    next_todo_id: Optional[int]
    is_overusing: bool
    projected_days_left: Optional[float]
    target_days: float


class DuePrompt(Frozen):
    kind: Literal["checkin", "slip_checkin"]
    at: str
    period_start: str
    period_end: str
    label: str


class NotificationState(Frozen):
    settings: NotificationSettingsOut
    upcoming: list[ScheduledNotification]
    due: list[DuePrompt]
    composed_craving_alert: Optional[ComposedCravingAlert] = None


# --------------------------------------------------------------------------- #
# Insights (the 5 engines)
# --------------------------------------------------------------------------- #
class LungDriver(Frozen):
    feature: str
    label: str
    value: str
    contribution_pct: float
    share: float


class LungInsight(Frozen):
    loss_pct: float
    cohort_median_loss_pct: float
    daily_puffs: float
    drivers: list[LungDriver]
    disclaimer: str


class CravingWindowOut(Frozen):
    start_minute: int
    end_minute: int
    start_label: str
    end_label: str
    label: str
    peak_label: str
    lift: float
    status: Literal["active", "upcoming"]
    seconds_to_start: int
    seconds_to_end: int
    avg_puffs_in_window: float
    hit_days: int = Field(0, description="Days you vaped more than usual in this window")
    seen_days: int = Field(0, description="Days Vapict had check-ins covering this window")
    confirmed: int = Field(0, description="Times you said this craving time was right")
    denied: int = Field(0, description="Times you said it wasn't")


class CravingInsight(Frozen):
    ready: bool
    progress: float
    checkins_used: int = 0
    days_used: int = 0
    smoothing_minutes: float = Field(0.0, description="Bandwidth picked by leave-one-day-out validation")
    message: str
    windows: list[CravingWindowOut]
    hourly_profile: list[float]
    now_minute: int
    feedback_prompt: Optional["CravingFeedbackPrompt"] = Field(
        None, description="A recent craving time to ask about: was it right?"
    )
    feedback_yes: int = Field(0, description="Answers saying a predicted craving time was right")
    feedback_total: int = Field(0, description="All answers about predicted craving times")


class CravingFeedbackPrompt(Frozen):
    day: date
    start_minute: int
    end_minute: int
    label: str
    when: Literal["now", "today", "yesterday"]


class CravingFeedbackRequest(BaseModel):
    user_id: str = UserId
    day: date
    start_minute: int = Field(ge=0, lt=1440)
    end_minute: int = Field(ge=0, lt=1440)
    accurate: bool


class ForecastInsight(Frozen):
    method: Literal["learned", "average"]
    empty_at: str
    hours_left: float
    days_left: float
    flat_days_left: float
    target_end_at: str
    on_track: bool
    days_vs_target: float
    next_24h: list[float]
    start_hour: int
    horizon_capped: bool


class CohortInsight(Frozen):
    top_pct: float
    percentile: float
    daily_puffs: float
    cohort_size: int
    cohort_median: float
    p90_threshold: float
    in_top_10: bool
    puffs_to_exit_top10: int


class NewsCard(Frozen):
    title: str
    source: str
    published: str
    url: str
    summary: str
    origin: str
    reason: str
    primary_signal: Optional[str] = None
    date: str


class Insights(Frozen):
    lung: LungInsight
    craving: CravingInsight
    forecast: ForecastInsight
    cohort: CohortInsight
    news: Optional[NewsCard]


class TodoOut(Frozen):
    id: int
    title: str
    deadline: Optional[str]
    consequence: Optional[str]
    completed: bool
    created_at: str


class CreateTodoRequest(BaseModel):
    user_id: str = UserId
    title: str = Field(min_length=1, max_length=120)
    deadline: str = Field(min_length=1, max_length=60)
    consequence: str = Field(min_length=1, max_length=160)

    @field_validator("title", "deadline", "consequence")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("can't be blank")
        return v.strip()


class ToggleTodoRequest(BaseModel):
    user_id: str = UserId
    completed: Optional[bool] = Field(None, description="Set explicitly; omit to flip")


class DashboardResponse(Frozen):
    user_id: str
    timezone: str
    generated_at: str
    taper: TaperStatus
    notifications: NotificationState
    insights: Insights
    todos: list[TodoOut] = []


class RankedArticle(NewsCard):
    relevance: float
    is_today: bool


class HabitSignal(Frozen):
    key: str
    label: str
    weight: float


class NewsFeed(Frozen):
    today: Optional[NewsCard]
    articles: list[RankedArticle]
    signals: list[HabitSignal]
    date: str
    corpus_size: int


# --------------------------------------------------------------------------- #
# Accounts
# --------------------------------------------------------------------------- #
class RegisterRequest(BaseModel):
    user_id: str = UserId
    username: str = Field(min_length=3, max_length=32)
    password: str = Field(min_length=8, max_length=200)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=8, max_length=200)


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=32)
    password: str = Field(min_length=1, max_length=200)


class AuthOut(Frozen):
    user_id: str
    username: str
    token: Optional[str] = Field(None, description="Bearer token; returned only on register and login")


# ---- Web Push ---------------------------------------------------------------------
class PushKeys(BaseModel):
    p256dh: str = Field(min_length=10, max_length=200)
    auth: str = Field(min_length=4, max_length=100)


class PushSubscribeRequest(BaseModel):
    user_id: str = UserId
    endpoint: str = Field(min_length=10, max_length=1000)
    keys: PushKeys


class PushUnsubscribeRequest(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)


class PushUserRequest(BaseModel):
    user_id: str = UserId


class PushConfig(Frozen):
    enabled: bool
    public_key: Optional[str] = None


class PushResult(Frozen):
    devices: int


class SeedProfileRequest(BaseModel):
    username: str = Field(min_length=3, max_length=32)
    password: str = Field(min_length=8, max_length=200)
    timezone: str = Field("America/Los_Angeles", max_length=64)
    starts_in_minutes: int = Field(5, ge=-60, le=180, description="Where the learned craving time should begin")
    days: int = Field(5, ge=3, le=14)


class SeedProfileOut(Frozen):
    user_id: str
    username: str
    craving_times: list[str]
