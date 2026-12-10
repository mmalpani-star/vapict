"""Realistic BLE GATT telemetry simulator for a smart vape.

Three layers live here so that history generation, the live demo drawer and
the Web Bluetooth bridge all share one source of truth:

1. **GATT wire format** – an 18-byte little-endian notification on the
   Vapict Telemetry characteristic (fits inside the default 23-byte ATT MTU).
2. **Device physics** – Li-ion open-circuit-voltage curve, per-puff energy
   draw (W x s) and e-liquid vaporisation (mg per joule).
3. **Behaviour model** – a circadian puff-intensity curve with two craving
   peaks, an AR(1) "craving pressure" latent state, session clustering, and a
   binge mode with longer, more frequent draws.
"""
from __future__ import annotations

import math
import struct
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Iterable

import numpy as np

# --------------------------------------------------------------------------- #
# 1. GATT wire format
# --------------------------------------------------------------------------- #
SERVICE_UUID = "7a9c0001-4f1b-4c8e-9a3d-5e2b7f6c1d01"
TELEMETRY_CHAR_UUID = "7a9c0002-4f1b-4c8e-9a3d-5e2b7f6c1d01"  # notify
CONTROL_CHAR_UUID = "7a9c0003-4f1b-4c8e-9a3d-5e2b7f6c1d01"  # write
PROTOCOL_VERSION = 1

FLAG_HEARTBEAT = 0x01  # status-only frame (no puff), e.g. charge / pod swap
FLAG_SIMULATED = 0x02
FLAG_BINGE = 0x04

# ver, flags, seq, unix_ts, puff_ms, wattage_dW, batt_mV, liquid_x100, nic_x10
_BODY = struct.Struct("<BBHIHHHHB")
PACKET_LEN = _BODY.size + 1  # + CRC-8


def crc8(data: bytes, poly: int = 0x07) -> int:
    crc = 0
    for byte in data:
        crc ^= byte
        for _ in range(8):
            crc = ((crc << 1) ^ poly) & 0xFF if crc & 0x80 else (crc << 1) & 0xFF
    return crc


def encode_packet(packet: dict, seq: int = 0, flags: int = 0) -> bytes:
    ts: datetime = packet["timestamp"]
    body = _BODY.pack(
        PROTOCOL_VERSION,
        flags & 0xFF,
        seq & 0xFFFF,
        int(ts.timestamp()),
        int(packet["puff_duration_ms"]) & 0xFFFF,
        int(round(packet["coil_wattage"] * 10)),
        int(packet["battery_voltage_mv"]),
        int(round(packet["e_liquid_remaining_pct"] * 100)),
        int(round(packet["nicotine_strength_pct"] * 10)),
    )
    return body + bytes([crc8(body)])


class PacketError(ValueError):
    pass


def decode_packet(raw: bytes) -> dict:
    if len(raw) != PACKET_LEN:
        raise PacketError(f"expected {PACKET_LEN} bytes, got {len(raw)}")
    body, crc = raw[:-1], raw[-1]
    if crc8(body) != crc:
        raise PacketError("CRC-8 mismatch")
    ver, flags, seq, ts, puff_ms, w_dw, mv, liq, nic = _BODY.unpack(body)
    if ver != PROTOCOL_VERSION:
        raise PacketError(f"unsupported protocol version {ver}")
    return {
        "timestamp": datetime.fromtimestamp(ts),
        "puff_duration_ms": puff_ms,
        "coil_wattage": w_dw / 10.0,
        "battery_voltage_mv": mv,
        "e_liquid_remaining_pct": liq / 100.0,
        "nicotine_strength_pct": nic / 10.0,
        "seq": seq,
        "flags": flags,
        "kind": "heartbeat" if flags & FLAG_HEARTBEAT else "puff",
    }


# --------------------------------------------------------------------------- #
# 2. Device physics
# --------------------------------------------------------------------------- #
BATTERY_CAPACITY_WH = 0.85 * 3.7  # 850 mAh single cell
POD_CAPACITY_MG = 2000.0  # 2 mL pod
LIQUID_MG_PER_JOULE = 0.115  # ~4.5 mg per 12.5 W x 3.1 s draw
CUTOFF_MV = 3300

# Resting open-circuit voltage curve (state of charge % -> mV)
_OCV_SOC = np.array([0, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], dtype=float)
_OCV_MV = np.array(
    [3300, 3500, 3580, 3660, 3710, 3750, 3790, 3840, 3900, 3970, 4070, 4200], dtype=float
)


def soc_to_mv(soc: float) -> int:
    return int(round(np.interp(np.clip(soc, 0, 100), _OCV_SOC, _OCV_MV)))


def mv_to_soc(mv: float) -> float:
    return float(np.interp(mv, _OCV_MV, _OCV_SOC))


def puff_battery_pct(wattage: float, duration_ms: float) -> float:
    joules = wattage * duration_ms / 1000.0
    return joules / 3600.0 / BATTERY_CAPACITY_WH * 100.0


def puff_liquid_pct(wattage: float, duration_ms: float) -> float:
    joules = wattage * duration_ms / 1000.0
    return joules * LIQUID_MG_PER_JOULE / POD_CAPACITY_MG * 100.0


@dataclass
class DeviceState:
    battery_soc: float = 100.0
    liquid_pct: float = 100.0
    coil_wattage: float = 12.5
    nicotine_strength_pct: float = 5.0

    @classmethod
    def from_packet(cls, packet) -> "DeviceState":
        get = (lambda k: packet[k]) if isinstance(packet, dict) else (lambda k: getattr(packet, k))
        return cls(
            battery_soc=mv_to_soc(get("battery_voltage_mv")),
            liquid_pct=float(get("e_liquid_remaining_pct")),
            coil_wattage=float(get("coil_wattage")),
            nicotine_strength_pct=float(get("nicotine_strength_pct")),
        )

    @property
    def dead(self) -> bool:
        return self.battery_soc <= 0.05 or self.liquid_pct <= 0.05

    def apply_puff(self, duration_ms: int) -> None:
        self.battery_soc = max(0.0, self.battery_soc - puff_battery_pct(self.coil_wattage, duration_ms))
        self.liquid_pct = max(0.0, self.liquid_pct - puff_liquid_pct(self.coil_wattage, duration_ms))

    def packet(self, ts: datetime, duration_ms: int, rng: np.random.Generator, kind: str = "puff") -> dict:
        # Voltage sag/noise of a few mV, as a real fuel-gauge ADC would report.
        mv = soc_to_mv(self.battery_soc) + int(rng.integers(-3, 4)) if self.battery_soc > 0 else CUTOFF_MV
        return {
            "timestamp": ts,
            "puff_duration_ms": int(duration_ms),
            "coil_wattage": round(self.coil_wattage, 1),
            "battery_voltage_mv": int(max(CUTOFF_MV, mv)),
            "e_liquid_remaining_pct": round(self.liquid_pct, 2),
            "nicotine_strength_pct": self.nicotine_strength_pct,
            "kind": kind,
        }


# --------------------------------------------------------------------------- #
# 3. Behaviour model
# --------------------------------------------------------------------------- #
def _circ_gauss(h: float, mu: float, sigma: float) -> float:
    d = (h - mu + 12.0) % 24.0 - 12.0
    return math.exp(-0.5 * (d / sigma) ** 2)


@dataclass
class HabitProfile:
    """Expected puffs/hour as a function of local hour-of-day."""

    base_rate: float = 6.5
    # (centre hour, width hours, amplitude puffs/h, is_relapse_peak)
    bumps: list = field(
        default_factory=lambda: [
            (8.3, 0.8, 5.0, False),  # wake-up hit
            (12.6, 0.7, 4.0, False),  # lunch
            (15.2, 0.55, 18.0, True),  # afternoon slump  -> craving window 1
            (23.0, 0.65, 19.0, True),  # late night       -> craving window 2
        ]
    )
    sleep_start: float = 1.3
    sleep_end: float = 6.8
    mean_session_puffs: float = 4.0
    median_puff_ms: float = 2700.0
    relapse_puff_ms: float = 3700.0

    def awake_factor(self, h: float) -> float:
        # smooth logistic fall-asleep / wake-up edges
        sig = lambda x: 1 / (1 + math.exp(-x))  # noqa: E731
        asleep = sig(4 * (h - self.sleep_start)) * sig(4 * (self.sleep_end - h))
        return 1.0 - 0.97 * asleep

    def intensity(self, h: float) -> float:
        rate = self.base_rate + sum(a * _circ_gauss(h, mu, s) for mu, s, a, _ in self.bumps)
        return max(0.02, rate * self.awake_factor(h))

    def relapse_score(self, h: float) -> float:
        return max((_circ_gauss(h, mu, s) for mu, s, _, r in self.bumps if r), default=0.0)


def sample_puff_duration(rng: np.random.Generator, profile: HabitProfile, relapse: float, binge: bool = False) -> int:
    median = profile.median_puff_ms + (profile.relapse_puff_ms - profile.median_puff_ms) * relapse
    if binge:
        median = max(median, profile.relapse_puff_ms * 1.05)
    return int(np.clip(rng.lognormal(math.log(median), 0.28), 600, 9000))


def generate_puff_times(
    start: datetime,
    end: datetime,
    rng: np.random.Generator,
    profile: HabitProfile,
    craving0: float = 0.0,
) -> tuple[list[tuple[datetime, float]], float]:
    """Sample (timestamp, relapse_score) for natural puffs between start and end.

    A latent AR(1) "craving pressure" z (hourly) multiplies the circadian
    intensity, which gives the hourly series realistic autocorrelation – the
    signal the DepletionForecaster's lag features learn from.
    Returns the samples and the final latent state so generation can resume.
    """
    out: list[tuple[datetime, float]] = []
    z = craving0
    slot = timedelta(minutes=5)
    t = start
    last_hour = None
    while t < end:
        if t.hour != last_hour:
            z = 0.65 * z + rng.normal(0, 0.28)
            last_hour = t.hour
        h = t.hour + t.minute / 60.0
        rate_puffs = profile.intensity(h) * math.exp(z)
        relapse = profile.relapse_score(h)
        mean_sess = profile.mean_session_puffs * (1 + 0.6 * relapse)
        n_sessions = rng.poisson(rate_puffs / mean_sess * (5 / 60))
        for _ in range(n_sessions):
            s = t + timedelta(seconds=float(rng.uniform(0, 300)))
            size = 1 + rng.poisson(mean_sess - 1)
            for _k in range(size):
                if s >= end:
                    break
                out.append((s, relapse))
                s += timedelta(seconds=float(rng.uniform(14, 70)))
        t += slot
    out.sort(key=lambda x: x[0])
    return out, z


class BleSimulator:
    """Generates GATT packets for the live demo drawer."""

    def __init__(self, profile: HabitProfile | None = None, seed: int | None = None):
        self.profile = profile or HabitProfile()
        self.rng = np.random.default_rng(seed)

    def single_puff(self, state: DeviceState, now: datetime) -> list[dict]:
        if state.dead:
            return []
        relapse = self.profile.relapse_score(now.hour + now.minute / 60)
        dur = sample_puff_duration(self.rng, self.profile, relapse)
        state.apply_puff(dur)
        return [state.packet(now, dur, self.rng)]

    def binge_burst(self, state: DeviceState, now: datetime, n: int | None = None) -> list[dict]:
        """A relapse binge: 10-16 long draws ~10-35 s apart, ending at `now`."""
        n = n or int(self.rng.integers(10, 17))
        gaps = self.rng.uniform(10, 35, size=n - 1)
        t = now - timedelta(seconds=float(gaps.sum()))
        packets = []
        for i in range(n):
            if state.dead:
                break
            dur = sample_puff_duration(self.rng, self.profile, 1.0, binge=True)
            state.apply_puff(dur)
            pkt = state.packet(t, dur, self.rng)
            pkt["binge"] = True
            packets.append(pkt)
            if i < n - 1:
                t += timedelta(seconds=float(gaps[i]))
        return packets

    def natural_span(self, state: DeviceState, start: datetime, end: datetime) -> list[dict]:
        """Puffs the user would naturally take between start and end (fast-forward)."""
        times, _ = generate_puff_times(start, end, self.rng, self.profile)
        packets = []
        for ts, relapse in times:
            if state.dead:
                break
            dur = sample_puff_duration(self.rng, self.profile, relapse)
            state.apply_puff(dur)
            packets.append(state.packet(ts, dur, self.rng))
        return packets

    @staticmethod
    def to_wire(packets: Iterable[dict], seq0: int) -> list[str]:
        out = []
        for i, p in enumerate(packets):
            flags = FLAG_SIMULATED | (FLAG_BINGE if p.get("binge") else 0)
            if p.get("kind") == "heartbeat":
                flags |= FLAG_HEARTBEAT
            out.append(encode_packet(p, seq0 + i, flags).hex())
        return out
