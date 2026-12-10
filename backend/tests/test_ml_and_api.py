"""Unit + integration tests: GATT codec, ML engines, bounds and API endpoints."""
from datetime import datetime, timedelta

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.ble_simulator import (
    PACKET_LEN,
    DeviceState,
    PacketError,
    decode_packet,
    encode_packet,
    mv_to_soc,
    soc_to_mv,
)
from app.main import app
from app.ml.features import circular_kde
from app.ml.generate_data import generate_cohort, lung_loss_truth
from app.ml.inference import CohortPercentileRanker, Puff, RelapseWindowDetector, fmt_clock


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        c.post("/api/ble/reset")
        yield c


# ------------------------------ BLE protocol ------------------------------ #
def test_packet_roundtrip_and_crc():
    p = {
        "timestamp": datetime(2026, 1, 1, 12, 0, 5),
        "puff_duration_ms": 3150,
        "coil_wattage": 12.5,
        "battery_voltage_mv": 3812,
        "e_liquid_remaining_pct": 47.25,
        "nicotine_strength_pct": 5.0,
    }
    raw = encode_packet(p, seq=7)
    assert len(raw) == PACKET_LEN == 18  # fits a default 23-byte ATT MTU
    d = decode_packet(raw)
    for k in p:
        assert d[k] == p[k]
    corrupted = raw[:-2] + bytes([raw[-2] ^ 0xFF]) + raw[-1:]
    with pytest.raises(PacketError):
        decode_packet(corrupted)


def test_voltage_soc_curve_monotonic():
    socs = np.linspace(0, 100, 21)
    mvs = [soc_to_mv(s) for s in socs]
    assert all(a < b for a, b in zip(mvs, mvs[1:]))
    assert abs(mv_to_soc(soc_to_mv(55)) - 55) < 1.0


def test_device_drains_per_puff():
    s = DeviceState()
    s.apply_puff(3000)
    assert 99.5 < s.battery_soc < 100 and 99.5 < s.liquid_pct < 100


# ------------------------------ ML engines -------------------------------- #
def test_cohort_and_dose_response_monotonic():
    df = generate_cohort(2000)
    assert len(df) == 2000 and df["lung_efficiency_loss_pct"].between(0, 35).all()
    lo = lung_loss_truth(50, 2500, 11, 3, 365)
    hi = lung_loss_truth(300, 4000, 11, 5, 365 * 4)
    assert hi > lo


def test_circular_kde_handles_midnight_wrap():
    mins = np.array([23 * 60 + 50, 5, 15])  # 23:50, 00:05, 00:15
    dens = circular_kde(mins)
    peak_min = int(np.argmax(dens)) * 5
    assert peak_min >= 23 * 60 or peak_min <= 30
    assert dens.mean() == pytest.approx(1.0)


def test_relapse_detector_finds_two_planted_windows():
    rng = np.random.default_rng(0)
    now = datetime(2026, 3, 10, 9, 0)
    puffs = []
    for d in range(14):
        day = now - timedelta(days=d + 1)
        for centre, n in [(15 * 60, 40), (22 * 60 + 45, 40), (10 * 60, 4), (19 * 60, 4)]:
            for m in rng.normal(centre, 25, n):
                ts = day.replace(hour=0, minute=0) + timedelta(minutes=float(m))
                puffs.append(Puff(ts, 3000, 12.5, 3800, 50, 5))
    puffs.sort(key=lambda p: p.ts)
    w = RelapseWindowDetector().fit(puffs, now).windows(now)
    assert len(w) == 2
    peaks = sorted(x["start_minute"] for x in w)
    assert 13 * 60 <= peaks[0] <= 15 * 60
    assert 21 * 60 <= peaks[1] <= 23 * 60
    assert all(x["status"] == "upcoming" and x["seconds_to_start"] > 0 for x in w)


def test_percentile_ranker_ecdf():
    r = CohortPercentileRanker(np.arange(1, 1001))
    assert r.rank(950)["top_pct"] == pytest.approx(5.0)
    out = r.rank(950)
    assert out["in_top_10"] and out["puffs_to_exit_top10"] > 0
    assert not r.rank(100)["in_top_10"]


def test_fmt_clock():
    assert fmt_clock(0) == "12:00 AM" and fmt_clock(14 * 60 + 30) == "2:30 PM"


# ------------------------------ API --------------------------------------- #
def test_dashboard_has_five_cards_within_bounds(client):
    r = client.get("/api/dashboard/1")
    assert r.status_code == 200
    d = r.json()
    assert 0 <= d["lung"]["loss_pct"] <= 40
    assert d["lung"]["headline"].startswith("-") and d["lung"]["reason"].startswith("Driven by")
    assert len(d["relapse"]["windows"]) == 2
    assert d["depletion"]["remaining_seconds"] >= 0
    assert d["depletion"]["limiting_factor"] in ("battery", "e_liquid")
    assert 0 < d["percentile"]["top_pct"] <= 100
    assert d["percentile"]["cohort_size"] == 10_000
    assert d["news"]["title"] and d["news"]["url"].startswith("https://")


def test_metrics_beat_baselines(client):
    m = client.get("/api/metrics").json()
    lung = m["lung_impact_model"]
    assert lung["r2"] > 0.9 and lung["rmse"] < lung["baseline_rmse_mean_predictor"]
    assert 0.9 < lung["calibration_slope"] < 1.1
    fc = m["depletion_forecaster"]
    assert fc["rmse_puffs_per_hour"] < fc["baseline_rmse_constant_rate"]
    assert fc["rmse_puffs_per_hour"] < fc["baseline_rmse_seasonal_naive_lag24"]


def test_binge_increases_daily_puffs_and_drains(client):
    before = client.get("/api/dashboard/1").json()
    r = client.post("/api/ble/simulate", json={"mode": "binge", "count": 15})
    assert r.status_code == 200 and r.json()["ingested"] == 15
    after = client.get("/api/dashboard/1").json()
    assert after["percentile"]["daily_puffs"] > before["percentile"]["daily_puffs"]
    assert after["ble"]["battery_pct"] < before["ble"]["battery_pct"]
    assert after["lung"]["loss_pct"] >= before["lung"]["loss_pct"]


def test_raw_gatt_ingest_and_rejects_bad_crc(client):
    p = {
        "timestamp": datetime.now(),
        "puff_duration_ms": 2800,
        "coil_wattage": 12.5,
        "battery_voltage_mv": 3790,
        "e_liquid_remaining_pct": 40.0,
        "nicotine_strength_pct": 5.0,
    }
    raw = encode_packet(p, seq=1)
    ok = client.post("/api/ble/puff", json={"raw_hex": raw.hex(), "source": "webble"})
    assert ok.status_code == 200 and ok.json()["packets"][0]["puff_duration_ms"] == 2800
    bad = raw[:-1] + bytes([raw[-1] ^ 0x01])
    assert client.post("/api/ble/puff", json={"raw_hex": bad.hex()}).status_code == 422


def test_fast_forward_and_charge(client):
    before = client.get("/api/dashboard/1").json()
    client.post("/api/ble/fast-forward", json={"hours": 4})
    after = client.get("/api/dashboard/1").json()
    assert after["sim_offset_hours"] == pytest.approx(before["sim_offset_hours"] + 4)
    client.post("/api/ble/charge", json={})
    charged = client.get("/api/dashboard/1").json()
    assert charged["ble"]["battery_pct"] > 99


def test_news_feed_ranks_library_with_todays_pick(client):
    r = client.get("/api/news/1")
    assert r.status_code == 200
    feed = r.json()
    arts = feed["articles"]
    assert len(arts) == feed["corpus_size"] >= 14
    assert sum(a["is_today"] for a in arts) == 1
    assert feed["today"]["title"] == next(a["title"] for a in arts if a["is_today"])
    assert arts[0]["relevance"] == 1.0
    assert all(a["relevance"] >= b["relevance"] for a, b in zip(arts, arts[1:]))
    assert feed["signals"] and abs(sum(s["weight"] for s in feed["signals"]) - 1) < 0.01


def test_unknown_user_404(client):
    assert client.get("/api/dashboard/999").status_code == 404
