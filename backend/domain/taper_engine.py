"""TaperService: vape capacity, burn rate, remaining puffs and the gradual taper.

All puff math lives here. Routers never touch it.

How remaining puffs are estimated
---------------------------------
* Every check-in covers a period and reports the puffs taken in it. Those puffs
  are subtracted from the vape (``logged_puffs``).
* Waking hours that no check-in covered are filled with the user's own average
  pace (a Bayesian blend of a population prior and their logged rate), so a
  missed check-in does not make the vape look fuller than it is.
* Box puff ratings ("15,000 puffs") are marketing numbers measured with short
  machine puffs. Vapict therefore learns the vape's *real* capacity in the
  user's own puffs: from how fast previous vapes ran out, or, on the first vape,
  from the user's answer "one vape lasts me N days" once enough check-ins exist.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from statistics import median
from typing import Optional

from sqlalchemy.orm import Session

from core.clock import Clock, is_valid_zone, iso_local, to_local, to_utc_naive, utcnow, zone
from core.database import Checkin, Device, NotificationSettings, User
from domain import timeline
from domain.errors import Conflict, InvalidInput, NotFound
from schemas import (
    CheckinOut,
    CheckinRequest,
    CheckinResponse,
    DayResult,
    DeviceOut,
    LadderOut,
    LearningOut,
    PaceOut,
    PresetOut,
    StartDeviceRequest,
    TaperStatus,
    UsageOut,
    VapeHistoryItem,
)


# --------------------------------------------------------------------------- #
# Value objects
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class DevicePreset:
    key: str
    label: str
    rated_puffs: int
    nicotine_pct: float
    eliquid_ml: Optional[float]
    description: str


PRESETS: tuple[DevicePreset, ...] = (
    DevicePreset("disposable_15000", "Big disposable", 15_000, 5.0, 18.0, "Rechargeable disposable, box says about 15,000 puffs"),
    DevicePreset("disposable_9000", "Medium disposable", 9_000, 5.0, 14.0, "Disposable, box says about 9,000 puffs"),
    DevicePreset("disposable_5000", "Small disposable", 5_000, 5.0, 10.0, "Disposable, box says about 5,000 puffs"),
    DevicePreset("pod_350", "Pod", 350, 5.0, 0.7, "One pod, about 350 puffs"),
)
CUSTOM_PRESET = "custom"
_PRESETS_BY_KEY = {p.key: p for p in PRESETS}


@dataclass(frozen=True)
class CheckinPoint:
    """Read-only view of one check-in for the analytics layer (naive UTC)."""

    start: datetime
    end: datetime
    puffs: int
    source: str


@dataclass(frozen=True)
class UsageSnapshot:
    """Everything the ML engines need about a user's current vape, already computed."""

    user_id: str
    tz_name: str
    now: datetime
    wake_minute: int
    sleep_minute: int
    device_started_at: datetime
    target_end_at: datetime
    nicotine_pct: float
    years_vaping: float
    checkins: tuple[CheckinPoint, ...]
    hourly_rate: float
    daily_rate: float
    remaining_puffs: float
    pace_status: str


@dataclass(frozen=True)
class _Burn:
    capacity: float
    logged: int
    covered_awake_h: float
    hourly_rate: float
    daily_rate: float
    estimated_used: float
    remaining: float
    today_logged: int
    today_estimated: float


# --------------------------------------------------------------------------- #
# Service
# --------------------------------------------------------------------------- #
class TaperService:
    POPULATION_DAILY_PUFFS = 85.0  # median adult vaper (puff-topography literature): a weak prior only
    PRIOR_WEIGHT_HOURS = 4.0
    CALIBRATION_MIN_HOURS = 8.0
    DEFAULT_GOAL_DAYS = 14
    LADDER_STEP_DAYS = 3.0
    MAX_PERIOD_HOURS = 12.0
    DEFAULT_PERIOD_HOURS = 1.0
    ON_PACE_TOLERANCE = 1.05
    MIN_TRACKED_HOURS = 2.0  # a day counts once check-ins cover at least this much of it
    DAYS_SHOWN = 30

    def __init__(self, session: Session, clock: Clock = utcnow):
        self._session = session
        self._now = clock

    # ---- public API --------------------------------------------------------
    @staticmethod
    def presets() -> list[PresetOut]:
        return [PresetOut(**p.__dict__) for p in PRESETS]

    def has_profile(self, user_id: str) -> bool:
        return self._session.get(User, user_id) is not None

    def start_device(self, req: StartDeviceRequest) -> TaperStatus:
        now = self._now()
        user = self._upsert_user(req)
        previous = self._active_device(user.id)
        if previous is not None:
            self._close_device(user, previous, now, req.previous_vape or "not_empty")

        preset = self._resolve_preset(req)
        rated = req.rated_puffs or preset.rated_puffs
        target = req.target_days or self.suggest_target_days(user.id, req.baseline_days)
        if target < req.baseline_days:
            raise InvalidInput(
                f"Pick a goal of at least {req.baseline_days:g} days: that's how long a vape lasts you now."
            )
        capacity, source = self._capacity_from_history(user.id, rated)
        self._session.add(
            Device(
                user_id=user.id,
                preset_key=preset.key,
                label=preset.label,
                rated_puffs=rated,
                nicotine_pct=req.nicotine_pct if req.nicotine_pct is not None else preset.nicotine_pct,
                eliquid_ml=req.eliquid_ml if req.eliquid_ml is not None else preset.eliquid_ml,
                baseline_days=req.baseline_days,
                target_days=target,
                capacity_puffs=capacity,
                capacity_source=source,
                started_at=now,
            )
        )
        self._session.commit()
        return self._require_status(user.id)

    def suggest_target_days(self, user_id: str, baseline_days: float) -> float:
        """Taper ladder: each vape aims ~3 days longer than the last one that hit its goal."""
        user = self._session.get(User, user_id)
        goal = float(user.goal_days if user else self.DEFAULT_GOAL_DAYS)
        last = self._closed_devices(user_id, limit=1)
        if last:
            d = last[0]
            reached = self._days_lasted(d) >= 0.9 * d.target_days
            nxt = d.target_days + self.LADDER_STEP_DAYS if reached else d.target_days
        else:
            nxt = baseline_days + self.LADDER_STEP_DAYS
        return float(max(baseline_days, min(goal, nxt)))

    def log_checkin(self, req: CheckinRequest) -> CheckinResponse:
        user = self._require_user(req.user_id)
        device = self._active_device(user.id)
        if device is None:
            raise Conflict("Start a vape first, then check in.")
        tz = zone(user.timezone)

        if req.client_ref:
            existing = (
                self._session.query(Checkin).filter_by(user_id=user.id, client_ref=req.client_ref).one_or_none()
            )
            if existing is not None:
                return CheckinResponse(
                    checkin=self._checkin_out(existing, tz), duplicate=True, status=self._require_status(user.id)
                )

        start, end = self._resolve_period(user.id, device, req)
        row = Checkin(
            user_id=user.id,
            device_id=device.id,
            client_ref=req.client_ref,
            created_at=self._now(),
            period_start=start,
            period_end=end,
            did_puff=req.did_you_puff == "yes",
            puffs_taken=req.puffs_taken,
            estimated=req.estimated,
            source=req.source,
        )
        self._session.add(row)
        self._session.commit()
        self._maybe_calibrate(user, device)
        return CheckinResponse(checkin=self._checkin_out(row, tz), duplicate=False, status=self._require_status(user.id))

    def status(self, user_id: str) -> Optional[TaperStatus]:
        user = self._require_user(user_id)
        device = self._active_device(user.id)
        return None if device is None else self._build_status(user, device)

    def snapshot(self, user_id: str) -> Optional[UsageSnapshot]:
        user = self._require_user(user_id)
        device = self._active_device(user.id)
        if device is None:
            return None
        now = self._now()
        checkins = self._checkins(device.id)
        burn = self._burn(user, device, checkins, now)
        return UsageSnapshot(
            user_id=user.id,
            tz_name=user.timezone,
            now=now,
            wake_minute=user.wake_minute,
            sleep_minute=user.sleep_minute,
            device_started_at=device.started_at,
            target_end_at=device.started_at + timedelta(days=device.target_days),
            nicotine_pct=device.nicotine_pct,
            years_vaping=user.years_vaping if user.years_vaping is not None else 1.0,
            checkins=tuple(CheckinPoint(c.period_start, c.period_end, c.puffs_taken, c.source) for c in checkins),
            hourly_rate=burn.hourly_rate,
            daily_rate=burn.daily_rate,
            remaining_puffs=burn.remaining,
            pace_status=self._pace_status(device, burn),
        )

    # ---- users & devices ---------------------------------------------------
    def _upsert_user(self, req: StartDeviceRequest) -> User:
        user = self._session.get(User, req.user_id)
        if req.timezone is not None and not is_valid_zone(req.timezone):
            raise InvalidInput(f"Unknown time zone '{req.timezone}'.")
        if user is None:
            user = User(id=req.user_id, created_at=self._now(), timezone=req.timezone or "UTC")
            self._session.add(user)
            self._session.flush()  # the user row must exist before rows that reference it
            self._session.add(NotificationSettings(user_id=req.user_id, changed_at=self._now()))
        elif req.timezone:
            user.timezone = req.timezone
        if req.years_vaping is not None:
            user.years_vaping = req.years_vaping
        if req.goal_days is not None:
            user.goal_days = req.goal_days
        self._session.flush()
        return user

    def _require_user(self, user_id: str) -> User:
        user = self._session.get(User, user_id)
        if user is None:
            raise NotFound("No Vapict profile with that id. Set up a vape first.")
        return user

    def _require_status(self, user_id: str) -> TaperStatus:
        status = self.status(user_id)
        assert status is not None
        return status

    @staticmethod
    def _resolve_preset(req: StartDeviceRequest) -> DevicePreset:
        if req.preset == CUSTOM_PRESET:
            if not req.rated_puffs:
                raise InvalidInput("Enter how many puffs your vape is rated for.")
            return DevicePreset(CUSTOM_PRESET, "Custom vape", req.rated_puffs, 5.0, None, "Your own puff count")
        preset = _PRESETS_BY_KEY.get(req.preset)
        if preset is None:
            raise InvalidInput(f"Unknown vape type '{req.preset}'.")
        return preset

    def _active_device(self, user_id: str) -> Optional[Device]:
        return (
            self._session.query(Device)
            .filter(Device.user_id == user_id, Device.ended_at.is_(None))
            .order_by(Device.started_at.desc())
            .first()
        )

    def _closed_devices(self, user_id: str, limit: int) -> list[Device]:
        return (
            self._session.query(Device)
            .filter(Device.user_id == user_id, Device.ended_at.isnot(None))
            .order_by(Device.ended_at.desc())
            .limit(limit)
            .all()
        )

    def _close_device(self, user: User, device: Device, now: datetime, reason: str) -> None:
        burn = self._burn(user, device, self._checkins(device.id), now)
        device.ended_at = now
        device.end_reason = reason
        device.puffs_used_at_end = burn.estimated_used
        self._session.flush()

    @staticmethod
    def _days_lasted(device: Device) -> float:
        end = device.ended_at or device.started_at
        return (end - device.started_at).total_seconds() / 86400

    def _capacity_from_history(self, user_id: str, rated: int) -> tuple[Optional[float], str]:
        """Real puffs per box-rated puff, learned from vapes that actually ran out."""
        emptied = [
            d
            for d in self._closed_devices(user_id, limit=6)
            if d.end_reason == "empty" and d.puffs_used_at_end and d.rated_puffs
        ][:3]
        if not emptied:
            return None, "box"
        factor = median(d.puffs_used_at_end / d.rated_puffs for d in emptied)
        return max(1.0, rated * factor), "last_vapes"

    def _maybe_calibrate(self, user: User, device: Device) -> None:
        """First vape: once ~a day of waking hours is covered, freeze capacity = pace x 'lasts me N days'."""
        if device.capacity_source != "box":
            return
        burn = self._burn(user, device, self._checkins(device.id), self._now())
        if burn.covered_awake_h < self.CALIBRATION_MIN_HOURS:
            return
        device.capacity_puffs = float(min(device.rated_puffs, max(burn.logged, burn.daily_rate * device.baseline_days)))
        device.capacity_source = "your_estimate"
        self._session.commit()

    # ---- check-ins ----------------------------------------------------------
    def _checkins(self, device_id: int) -> list[Checkin]:
        return self._session.query(Checkin).filter(Checkin.device_id == device_id).order_by(Checkin.period_end).all()

    def _resolve_period(self, user_id: str, device: Device, req: CheckinRequest) -> tuple[datetime, datetime]:
        now = self._now()
        end_src = req.period_end or req.timestamp
        end = to_utc_naive(end_src) if end_src else now
        if end > now + timedelta(minutes=5):
            raise InvalidInput("That check-in is in the future.")
        if end <= device.started_at:
            raise InvalidInput("That time is before you started this vape.")
        if req.period_start:
            start = to_utc_naive(req.period_start)
        else:
            last = (
                self._session.query(Checkin.period_end)
                .filter(Checkin.device_id == device.id, Checkin.period_end <= end)
                .order_by(Checkin.period_end.desc())
                .first()
            )
            default = end - timedelta(hours=self.DEFAULT_PERIOD_HOURS)
            start = last[0] if last and end - last[0] <= timedelta(hours=self.MAX_PERIOD_HOURS) else default
            if start >= end:
                start = default
        if start >= end:
            raise InvalidInput("The check-in period must end after it starts.")
        if end - start > timedelta(hours=self.MAX_PERIOD_HOURS):
            raise InvalidInput(f"A check-in can cover at most {self.MAX_PERIOD_HOURS:g} hours.")
        return max(start, device.started_at), end

    @staticmethod
    def _checkin_out(c: Checkin, tz) -> CheckinOut:
        return CheckinOut(
            id=c.id,
            period_start=iso_local(c.period_start, tz),
            period_end=iso_local(c.period_end, tz),
            did_puff=c.did_puff,
            puffs_taken=c.puffs_taken,
            estimated=c.estimated,
            source=c.source,
        )

    # ---- burn-rate math -----------------------------------------------------
    def _burn(self, user: User, device: Device, checkins: list[Checkin], now: datetime) -> _Burn:
        tz = zone(user.timezone)
        wake, sleep = user.wake_minute, user.sleep_minute
        awake_per_day_h = timeline.awake_minutes_per_day(wake, sleep) / 60
        start = device.started_at
        end = max(now, start)

        covered = timeline.merge((max(c.period_start, start), min(c.period_end, end)) for c in checkins)
        awake = timeline.awake_segments(start, end, tz, wake, sleep)
        covered_awake_h = timeline.hours(timeline.intersect(covered, awake))
        uncovered_awake_h = max(0.0, timeline.hours(awake) - covered_awake_h)
        logged = sum(c.puffs_taken for c in checkins)

        prior_rate = self.POPULATION_DAILY_PUFFS / awake_per_day_h
        hourly = (prior_rate * self.PRIOR_WEIGHT_HOURS + logged) / (self.PRIOR_WEIGHT_HOURS + covered_awake_h)
        estimated_used = logged + hourly * uncovered_awake_h
        capacity = float(device.capacity_puffs or device.rated_puffs)

        day0 = timeline.local_day_start(to_local(end, tz).date(), tz)
        today_logged = 0.0
        for c in checkins:
            span = (c.period_end - c.period_start).total_seconds() / 3600
            if span > 0:
                today_logged += c.puffs_taken * timeline.overlap_hours((c.period_start, c.period_end), (day0, end)) / span
        today_awake = timeline.awake_segments(max(day0, start), end, tz, wake, sleep)
        today_gap_h = max(0.0, timeline.hours(today_awake) - timeline.hours(timeline.intersect(covered, today_awake)))

        return _Burn(
            capacity=capacity,
            logged=logged,
            covered_awake_h=covered_awake_h,
            hourly_rate=hourly,
            daily_rate=hourly * awake_per_day_h,
            estimated_used=estimated_used,
            remaining=max(0.0, capacity - estimated_used),
            today_logged=int(round(today_logged)),
            today_estimated=today_logged + hourly * today_gap_h,
        )

    def _pace_status(self, device: Device, burn: _Burn) -> str:
        budget = burn.capacity / device.target_days
        return "on_pace" if burn.daily_rate <= budget * self.ON_PACE_TOLERANCE else "overusing"

    # ---- status assembly ----------------------------------------------------
    def _build_status(self, user: User, device: Device) -> TaperStatus:
        now = self._now()
        tz = zone(user.timezone)
        checkins = self._checkins(device.id)
        burn = self._burn(user, device, checkins, now)

        elapsed_days = max(0.0, (now - device.started_at).total_seconds() / 86400)
        target_end = device.started_at + timedelta(days=device.target_days)
        budget = burn.capacity / device.target_days
        days_left = burn.remaining / burn.daily_rate if burn.daily_rate > 0 else 999.0
        learning_conf = (
            "none" if not checkins else "low" if burn.covered_awake_h < 6 else "medium" if burn.covered_awake_h < 24 else "high"
        )
        last = checkins[-1].period_end if checkins else None

        return TaperStatus(
            device=DeviceOut(
                id=device.id,
                preset_key=device.preset_key,
                label=device.label,
                rated_puffs=device.rated_puffs,
                nicotine_pct=device.nicotine_pct,
                eliquid_ml=device.eliquid_ml,
                baseline_days=device.baseline_days,
                target_days=device.target_days,
                started_at=iso_local(device.started_at, tz),
                target_end_at=iso_local(target_end, tz),
                day_number=int(elapsed_days) + 1,
                days_elapsed=round(elapsed_days, 2),
            ),
            usage=UsageOut(
                capacity_puffs=round(burn.capacity),
                capacity_source=device.capacity_source,
                logged_puffs=burn.logged,
                estimated_used=round(burn.estimated_used, 1),
                remaining_puffs=round(burn.remaining, 1),
                remaining_pct=round(100 * burn.remaining / burn.capacity, 1) if burn.capacity else 0.0,
                today_logged=burn.today_logged,
                today_estimated=round(burn.today_estimated, 1),
                daily_rate=round(burn.daily_rate, 1),
                daily_budget=round(budget, 1),
                budget_left_today=round(budget - burn.today_estimated, 1),
            ),
            pace=PaceOut(
                status=self._pace_status(device, burn),
                has_data=bool(checkins),
                projected_total_days=round(burn.capacity / burn.daily_rate, 1) if burn.daily_rate > 0 else 999.0,
                days_left_at_pace=round(days_left, 2),
                target_days_left=round((target_end - now).total_seconds() / 86400, 2),
                empty_at_pace=iso_local(now + timedelta(days=min(days_left, 365)), tz),
            ),
            learning=LearningOut(
                checkins=len(checkins),
                covered_hours=round(burn.covered_awake_h, 1),
                confidence=learning_conf,
                last_checkin_at=iso_local(last, tz),
            ),
            ladder=self._ladder(user, device),
            history=self._history(user.id, tz),
            finished_estimate=burn.remaining <= 0,
            **self._day_summary(user, now),
        )

    # ---- successful days ------------------------------------------------------
    def _day_summary(self, user: User, now: datetime) -> dict:
        """Each local day, across every vape: estimated puffs vs that day's limit.

        The limit is the vape's daily budget (capacity / goal days), scaled down on
        days the vape was only used part of. A finished day is a success when the
        estimate stayed within it; days with too few check-ins are left out.
        """
        tz = zone(user.timezone)
        wake, sleep = user.wake_minute, user.sleep_minute
        awake_per_day_h = timeline.awake_minutes_per_day(wake, sleep) / 60
        today = to_local(now, tz).date()
        per_day: dict = {}
        devices = self._session.query(Device).filter(Device.user_id == user.id).order_by(Device.started_at).all()
        for device in devices:
            end = min(device.ended_at or now, now)
            if end <= device.started_at:
                continue
            checkins = self._checkins(device.id)
            burn = self._burn(user, device, checkins, end)
            budget = burn.capacity / device.target_days
            covered = timeline.merge((c.period_start, c.period_end) for c in checkins)
            day = to_local(device.started_at, tz).date()
            while day <= to_local(end, tz).date():
                lo = max(timeline.local_day_start(day, tz), device.started_at)
                hi = min(timeline.local_day_start(day + timedelta(days=1), tz), end)
                day_awake = timeline.awake_segments(lo, hi, tz, wake, sleep)
                awake_h = timeline.hours(day_awake)
                cov_h = timeline.hours(timeline.intersect(covered, day_awake))
                logged = 0.0
                n = 0
                for c in checkins:
                    span = (c.period_end - c.period_start).total_seconds() / 3600
                    ov = timeline.overlap_hours((c.period_start, c.period_end), (lo, hi))
                    if span > 0 and ov > 0:
                        logged += c.puffs_taken * ov / span
                        n += 1
                # a whole day gets the whole limit; a day the vape was used only part of gets its share
                share = 1.0 if day == today else min(1.0, awake_h / awake_per_day_h)
                d = per_day.setdefault(day, {"puffs": 0.0, "limit": 0.0, "cov": 0.0, "n": 0})
                d["puffs"] += logged + burn.hourly_rate * max(0.0, awake_h - cov_h)
                d["limit"] += budget * share
                d["cov"] += cov_h
                d["n"] += n
                day += timedelta(days=1)

        results: list[DayResult] = []
        for day in sorted(per_day):
            d = per_day[day]
            if d["cov"] < self.MIN_TRACKED_HOURS and day != today:
                continue
            ok = None if day == today else d["puffs"] <= d["limit"] * self.ON_PACE_TOLERANCE
            results.append(
                DayResult(date=day.isoformat(), puffs=round(d["puffs"], 1), limit=round(d["limit"], 1), success=ok, checkins=d["n"])
            )
        finished = [r for r in results if r.success is not None]
        streak = 0
        for r in reversed(finished):
            if not r.success:
                break
            streak += 1
        return {
            "days": results[-self.DAYS_SHOWN :],
            "successful_days": sum(1 for r in finished if r.success),
            "tracked_days": len(finished),
            "streak": streak,
        }

    def _ladder(self, user: User, device: Device) -> LadderOut:
        first = (
            self._session.query(Device).filter(Device.user_id == user.id).order_by(Device.started_at).first()
        )
        start = first.baseline_days if first else device.baseline_days
        goal = user.goal_days
        steps, d = [], start
        while d < goal:
            steps.append(round(d, 1))
            d += self.LADDER_STEP_DAYS
        steps.append(float(goal))
        return LadderOut(
            baseline_days=start,
            current_target_days=device.target_days,
            goal_days=goal,
            steps=steps,
            next_target_days=min(float(goal), device.target_days + self.LADDER_STEP_DAYS),
        )

    def _history(self, user_id: str, tz) -> list[VapeHistoryItem]:
        out = []
        for d in self._closed_devices(user_id, limit=5):
            lasted = self._days_lasted(d)
            out.append(
                VapeHistoryItem(
                    label=d.label,
                    started_at=iso_local(d.started_at, tz),
                    days_lasted=round(lasted, 1),
                    target_days=d.target_days,
                    ran_out=d.end_reason == "empty",
                    reached_target=lasted >= 0.9 * d.target_days,
                )
            )
        return out
