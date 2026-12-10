"""BLE ingestion + demo simulator controls.

Every packet – whether from a real device via Web Bluetooth, the REST API or
the simulator – goes through the same encode -> CRC -> decode path, so the
demo exercises the real GATT wire format end to end.
"""
from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.ble_simulator import (
    CONTROL_CHAR_UUID,
    FLAG_BINGE,
    FLAG_HEARTBEAT,
    FLAG_SIMULATED,
    PACKET_LEN,
    SERVICE_UUID,
    TELEMETRY_CHAR_UUID,
    BleSimulator,
    DeviceState,
    PacketError,
    decode_packet,
    encode_packet,
)
from app.database import BlePacket, User, get_session
from app.ml.inference import last_packet, sim_now
from app.schemas import BlePacketIn, FastForwardRequest, IngestResult, SimulateRequest, UserRequest

router = APIRouter(prefix="/api/ble", tags=["ble"])
_simulator = BleSimulator()


def _user(session: Session, user_id: int) -> User:
    user = session.get(User, user_id)
    if user is None:
        raise HTTPException(404, f"user {user_id} not found")
    return user


def _state(session: Session, user: User) -> DeviceState:
    lp = last_packet(session, user.id, sim_now(user))
    return DeviceState.from_packet(lp) if lp else DeviceState()


def ingest(session: Session, user: User, packets: list[dict], source: str) -> list[BlePacket]:
    rows = []
    for p in packets:
        flags = (FLAG_SIMULATED if source == "sim" else 0) | (FLAG_BINGE if p.get("binge") else 0)
        if p.get("kind") == "heartbeat":
            flags |= FLAG_HEARTBEAT
        raw = p.get("raw") or encode_packet(p, user.packet_seq, flags)
        d = decode_packet(raw)  # round-trip through the wire format (validates CRC)
        row = BlePacket(
            user_id=user.id,
            timestamp=p["timestamp"],  # keep sub-second precision of the source
            puff_duration_ms=d["puff_duration_ms"],
            coil_wattage=d["coil_wattage"],
            battery_voltage_mv=d["battery_voltage_mv"],
            e_liquid_remaining_pct=d["e_liquid_remaining_pct"],
            nicotine_strength_pct=d["nicotine_strength_pct"],
            kind=d["kind"],
            source=source,
            seq=user.packet_seq,
            raw_hex=raw.hex(),
        )
        user.packet_seq += 1
        session.add(row)
        rows.append(row)
    if source == "webble":
        user.link_mode = "web-bluetooth"
    session.commit()
    return rows


def _result(rows: list[BlePacket], user: User, message: str = "") -> dict:
    return {
        "ingested": len(rows),
        "packets": [
            {
                "timestamp": r.timestamp,
                "puff_duration_ms": r.puff_duration_ms,
                "coil_wattage": r.coil_wattage,
                "battery_voltage_mv": r.battery_voltage_mv,
                "e_liquid_remaining_pct": r.e_liquid_remaining_pct,
                "nicotine_strength_pct": r.nicotine_strength_pct,
                "kind": r.kind,
                "raw_hex": r.raw_hex,
            }
            for r in rows[-40:]
        ],
        "sim_now": sim_now(user),
        "message": message,
    }


@router.get("/gatt")
def gatt_profile():
    """GATT profile for Web Bluetooth clients / firmware engineers."""
    return {
        "service_uuid": SERVICE_UUID,
        "telemetry_characteristic_uuid": TELEMETRY_CHAR_UUID,
        "control_characteristic_uuid": CONTROL_CHAR_UUID,
        "packet_length": PACKET_LEN,
        "byte_order": "little-endian",
        "layout": [
            {"offset": 0, "type": "u8", "field": "protocol_version"},
            {"offset": 1, "type": "u8", "field": "flags", "bits": {"0": "heartbeat", "1": "simulated", "2": "binge"}},
            {"offset": 2, "type": "u16", "field": "sequence"},
            {"offset": 4, "type": "u32", "field": "unix_timestamp_s"},
            {"offset": 8, "type": "u16", "field": "puff_duration_ms"},
            {"offset": 10, "type": "u16", "field": "coil_wattage_x10"},
            {"offset": 12, "type": "u16", "field": "battery_voltage_mv"},
            {"offset": 14, "type": "u16", "field": "e_liquid_remaining_pct_x100"},
            {"offset": 16, "type": "u8", "field": "nicotine_strength_pct_x10"},
            {"offset": 17, "type": "u8", "field": "crc8_poly_0x07"},
        ],
    }


@router.post("/puff", response_model=IngestResult)
def ingest_puff(body: BlePacketIn, session: Session = Depends(get_session)):
    user = _user(session, body.user_id)
    if body.raw_hex:
        try:
            raw = bytes.fromhex(body.raw_hex.replace(" ", ""))
            d = decode_packet(raw)
        except (ValueError, PacketError) as exc:
            raise HTTPException(422, f"bad GATT packet: {exc}") from exc
        d["raw"] = raw
        # Live Web Bluetooth packets are stamped on arrival in the user's clock.
        if body.source == "webble":
            d["timestamp"] = sim_now(user)
        packet = d
    else:
        packet = {
            "timestamp": body.timestamp or sim_now(user),
            "puff_duration_ms": body.puff_duration_ms,
            "coil_wattage": body.coil_wattage,
            "battery_voltage_mv": body.battery_voltage_mv,
            "e_liquid_remaining_pct": body.e_liquid_remaining_pct,
            "nicotine_strength_pct": body.nicotine_strength_pct,
            "kind": "puff" if body.puff_duration_ms else "heartbeat",
        }
    rows = ingest(session, user, [packet], body.source)
    return _result(rows, user, "packet ingested")


@router.post("/simulate", response_model=IngestResult)
def simulate(body: SimulateRequest, session: Session = Depends(get_session)):
    user = _user(session, body.user_id)
    state = _state(session, user)
    now = sim_now(user)
    if body.mode == "single":
        packets = _simulator.single_puff(state, now)
    else:
        packets = _simulator.binge_burst(state, now, body.count)
    if not packets:
        return _result([], user, "device depleted – charge battery or swap pod")
    rows = ingest(session, user, packets, "sim")
    return _result(rows, user, f"{len(rows)} puff(s) streamed over simulated GATT")


@router.post("/fast-forward", response_model=IngestResult)
def fast_forward(body: FastForwardRequest, session: Session = Depends(get_session)):
    user = _user(session, body.user_id)
    state = _state(session, user)
    start = sim_now(user)
    end = start + timedelta(hours=body.hours)
    packets = _simulator.natural_span(state, start, end)
    user.sim_offset_s = (user.sim_offset_s or 0) + body.hours * 3600
    rows = ingest(session, user, packets, "sim") if packets else []
    session.commit()
    msg = f"advanced {body.hours:g}h · {len(rows)} natural puffs"
    if state.dead:
        msg += " · device ran out"
    return _result(rows, user, msg)


def _heartbeat(session: Session, user: User, battery: bool) -> list[BlePacket]:
    state = _state(session, user)
    if battery:
        state.battery_soc = 100.0
    else:
        state.liquid_pct = 100.0
    pkt = state.packet(sim_now(user), 0, _simulator.rng, kind="heartbeat")
    return ingest(session, user, [pkt], "sim")


@router.post("/charge", response_model=IngestResult)
def charge(body: UserRequest, session: Session = Depends(get_session)):
    user = _user(session, body.user_id)
    return _result(_heartbeat(session, user, battery=True), user, "battery charged to 100%")


@router.post("/swap-pod", response_model=IngestResult)
def swap_pod(body: UserRequest, session: Session = Depends(get_session)):
    user = _user(session, body.user_id)
    return _result(_heartbeat(session, user, battery=False), user, "fresh 2 mL pod inserted")


@router.post("/reset")
def reset(session: Session = Depends(get_session)):
    from app.ml.generate_data import seed_database
    from app.ml.inference import Engines
    from app.ml.train import train_all

    info = seed_database(session)
    train_all(session)
    Engines.clear()
    return {"status": "reset", **info}
