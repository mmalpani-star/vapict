"""Pydantic models for BLE ingestion, demo controls and the 5 dashboard cards."""
from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, model_validator


# ----------------------------- BLE ingestion ------------------------------- #
class BlePacketIn(BaseModel):
    """Either a raw GATT notification (`raw_hex`) or decoded fields."""

    user_id: int = 1
    raw_hex: Optional[str] = Field(None, description="18-byte Telemetry characteristic value, hex encoded")
    source: Literal["webble", "api", "sim"] = "api"
    timestamp: Optional[datetime] = None
    puff_duration_ms: Optional[int] = Field(None, ge=0, le=20000)
    coil_wattage: Optional[float] = Field(None, ge=1, le=250)
    battery_voltage_mv: Optional[int] = Field(None, ge=2500, le=4400)
    e_liquid_remaining_pct: Optional[float] = Field(None, ge=0, le=100)
    nicotine_strength_pct: Optional[float] = Field(None, ge=0, le=10)

    @model_validator(mode="after")
    def _one_form(self):
        fields = (self.puff_duration_ms, self.coil_wattage, self.battery_voltage_mv,
                  self.e_liquid_remaining_pct, self.nicotine_strength_pct)
        if self.raw_hex is None and any(v is None for v in fields):
            raise ValueError("provide raw_hex or all telemetry fields")
        return self


class BlePacketOut(BaseModel):
    timestamp: datetime
    puff_duration_ms: int
    coil_wattage: float
    battery_voltage_mv: int
    e_liquid_remaining_pct: float
    nicotine_strength_pct: float
    kind: str
    raw_hex: Optional[str] = None


class IngestResult(BaseModel):
    ingested: int
    packets: list[BlePacketOut]
    sim_now: datetime
    message: str = ""


class SimulateRequest(BaseModel):
    user_id: int = 1
    mode: Literal["single", "binge"] = "single"
    count: Optional[int] = Field(None, ge=2, le=40)


class FastForwardRequest(BaseModel):
    user_id: int = 1
    hours: float = Field(3.0, gt=0, le=72)


class UserRequest(BaseModel):
    user_id: int = 1


# ----------------------------- Dashboard cards ----------------------------- #
class Driver(BaseModel):
    feature: str
    label: str
    value: str
    contribution_pct: float
    share: float


class LungCard(BaseModel):
    loss_pct: float
    headline: str
    reason: str
    drivers: list[Driver]
    cohort_median_loss_pct: float
    daily_puffs: float
    avg_puff_duration_ms: float
    long_draws_per_day: float
    disclaimer: str
    model: str


class RelapseWindow(BaseModel):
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


class RelapseCard(BaseModel):
    windows: list[RelapseWindow] = Field(..., min_length=2, max_length=2)
    next_window_index: Optional[int]
    hourly_profile: list[float]
    now_minute: int
    model: str


class Reservoir(BaseModel):
    pct: float
    runout_at: str
    remaining_seconds: int
    puffs_left: Optional[int]


class DepletionCard(BaseModel):
    remaining_seconds: int
    remaining_label: str
    depletion_at: str
    depletion_label: str
    limiting_factor: Literal["battery", "e_liquid"]
    battery: Reservoir
    e_liquid: Reservoir
    naive_remaining_seconds: int
    naive_label: str
    forecast_next_24h: list[float]
    forecast_start_hour: int
    drain_model: dict
    model: str


class PercentileCard(BaseModel):
    top_pct: float
    percentile: float
    daily_puffs: float
    cohort_size: int
    cohort_median: float
    p90_threshold: float
    in_top_10: bool
    puffs_to_exit_top10: int
    headline: str
    subline: str
    histogram: list[float]
    user_bin: int
    model: str


class NewsCard(BaseModel):
    title: str
    source: str
    published: str
    url: str
    summary: str
    origin: str
    score: float
    matched_signals: list[str]
    reason: str
    date: str
    primary_signal: Optional[str] = None


class BleStatus(BaseModel):
    connected: bool
    link_mode: str
    device_name: str
    device_id: str
    firmware: str
    service_uuid: str
    rssi_dbm: int
    last_packet_at: Optional[str]
    last_packet_age_s: Optional[int]
    last_packet_hex: Optional[str]
    packets_total: int
    puffs_today: int
    puffs_last_24h: int
    battery_pct: float
    battery_voltage_mv: Optional[int]
    e_liquid_pct: float
    coil_wattage: float
    nicotine_strength_pct: float


class Dashboard(BaseModel):
    user_id: int
    user_name: str
    generated_at: str
    sim_now: str
    sim_offset_hours: float
    ble: BleStatus
    lung: LungCard
    relapse: RelapseCard
    depletion: DepletionCard
    percentile: PercentileCard
    news: Optional[NewsCard]
    features: dict
