"""End-to-end behaviour through the HTTP API, with a controllable clock."""
import uuid
from datetime import datetime, timedelta


def uid() -> str:
    return "u" + uuid.uuid4().hex[:16]


def start(client, user, **kw):
    body = {"user_id": user, "preset": "disposable_5000", "baseline_days": 4, "timezone": "UTC", "years_vaping": 2}
    headers = kw.pop("headers", None)
    body.update(kw)
    return client.post("/api/device/start", json=body, headers=headers)


def checkin(client, user, a: datetime, b: datetime, puffs: int, **kw):
    body = {
        "user_id": user,
        "did_you_puff": "yes" if puffs else "no",
        "puffs_taken": puffs,
        "period_start": a.isoformat() + "Z",
        "period_end": b.isoformat() + "Z",
    }
    body.update(kw)
    return client.post("/api/checkin", json=body)


HEAVY = {(14, 16), (20, 22)}  # planted craving windows (UTC == local here)
PERIODS = [(8, 10), (10, 12), (12, 14), (14, 16), (16, 18), (18, 20), (20, 22), (22, 23)]


def log_days(client, clock, user, day0: datetime, days: int, heavy=30, light=4):
    for d in range(days):
        base = day0 + timedelta(days=d)
        for h0, h1 in PERIODS:
            a, b = base.replace(hour=h0), base.replace(hour=h1)
            clock.set(b + timedelta(minutes=1))
            r = checkin(client, user, a, b, heavy if (h0, h1) in HEAVY else light, source="notification")
            assert r.status_code == 200, r.text


# --------------------------------------------------------------------------- #
def test_presets_and_custom_validation(client):
    keys = {p["key"] for p in client.get("/api/device/presets").json()}
    assert {"disposable_15000", "disposable_9000", "disposable_5000", "pod_350"} <= keys
    assert start(client, uid(), preset="custom").status_code == 422
    r = start(client, uid(), preset="custom", rated_puffs=1200)
    assert r.status_code == 200 and r.json()["device"]["rated_puffs"] == 1200


def test_start_creates_profile_with_learning_schedule(client):
    u = uid()
    r = start(client, u)
    assert r.status_code == 200
    t = r.json()
    assert t["device"]["target_days"] == 7  # baseline 4 + one ladder step
    assert t["usage"]["remaining_puffs"] == 5000 and t["usage"]["capacity_source"] == "box"
    d = client.get(f"/api/dashboard/{u}").json()
    s = d["notifications"]["settings"]
    assert s["learning_enabled"] is True and s["intervention_enabled"] is False and s["mode"] == "interval" and s["interval_hours"] == 2
    assert d["notifications"]["upcoming"] and all(n["category"] == "VAPE_CHECKIN" for n in d["notifications"]["upcoming"])
    assert client.get("/api/dashboard/nobody-here").status_code == 404


def test_goal_must_not_be_shorter_than_baseline(client):
    assert start(client, uid(), target_days=2).status_code == 422


def test_checkin_validation_and_idempotency(client, clock):
    u = uid()
    start(client, u)
    clock.advance(hours=3)
    now = clock()
    bad = client.post("/api/checkin", json={"user_id": u, "did_you_puff": "no", "puffs_taken": 3})
    assert bad.status_code == 422
    future = checkin(client, u, now, now + timedelta(hours=2), 2)
    assert future.status_code == 422
    before = checkin(client, u, now - timedelta(hours=10), now - timedelta(hours=9), 2)
    assert before.status_code == 422
    r1 = checkin(client, u, now - timedelta(hours=1), now, 5, client_ref="abc123")
    r2 = checkin(client, u, now - timedelta(hours=1), now, 5, client_ref="abc123")
    assert r1.status_code == r2.status_code == 200
    assert r2.json()["duplicate"] is True
    assert r2.json()["status"]["usage"]["logged_puffs"] == 5


def test_checkins_subtract_and_gaps_are_filled(client, clock):
    u = uid()
    start(client, u)  # 07:00
    clock.set(datetime(2026, 3, 2, 12, 0))
    r = checkin(client, u, datetime(2026, 3, 2, 10), datetime(2026, 3, 2, 12), 20).json()["status"]["usage"]
    assert r["logged_puffs"] == 20
    # 08:00-10:00 was awake but unanswered: filled with the user's own pace, so more than 20 are used.
    assert r["estimated_used"] > 20
    assert r["remaining_puffs"] == round(5000 - r["estimated_used"], 1)


def test_first_vape_learns_capacity_and_pace(client, clock):
    u = uid()
    start(client, u)
    log_days(client, clock, u, datetime(2026, 3, 2), days=1)
    usage = client.get(f"/api/dashboard/{u}").json()["taper"]["usage"]
    # 2 heavy periods x30 + 6 light x4 = 84 puffs over a 15h waking day; "lasts me 4 days" -> ~336
    assert usage["capacity_source"] == "your_estimate"
    assert 250 < usage["capacity_puffs"] < 450


def test_overusing_when_burning_faster_than_budget(client, clock):
    u = uid()
    start(client, u, target_days=14)
    log_days(client, clock, u, datetime(2026, 3, 2), days=2, heavy=60, light=15)
    pace = client.get(f"/api/dashboard/{u}").json()["taper"]["pace"]
    # capacity was calibrated at day 1's pace for 4 days; a 14-day goal needs a much lower rate
    assert pace["status"] == "overusing"


def test_craving_windows_forecast_and_intervention(client, clock):
    u = uid()
    start(client, u, target_days=7)
    log_days(client, clock, u, datetime(2026, 3, 2), days=5)
    d = client.get(f"/api/dashboard/{u}").json()
    craving = d["insights"]["craving"]
    assert craving["ready"] is True and len(craving["windows"]) == 2
    found = sorted((w["start_minute"], w["end_minute"]) for w in craving["windows"])
    for (s, e), (h0, h1) in zip(found, sorted(HEAVY)):
        assert s < h1 * 60 and e > h0 * 60  # each window overlaps its planted craving period
    assert d["insights"]["forecast"]["method"] == "learned"
    assert d["notifications"]["settings"]["can_start_alerts"] is True

    # Turning alerts on does NOT turn learning off: both kinds are scheduled together.
    r = client.post("/api/schedule", json={"user_id": u, "intervention_enabled": True})
    assert r.status_code == 200
    assert r.json()["intervention_enabled"] is True and r.json()["learning_enabled"] is True
    up = client.get(f"/api/dashboard/{u}").json()["notifications"]["upcoming"]
    kinds = {n["kind"] for n in up}
    assert kinds == {"checkin", "craving_alert"}  # regular check-ins cover the windows: no extra slip check-in
    alerts = [n for n in up if n["kind"] == "craving_alert"]
    assert all(n["category"] == "CRAVING_ALERT" for n in alerts)
    a = alerts[0]
    assert a["at"] == a["period_start"]  # fires as the craving time begins
    assert all(w["seen_days"] >= 3 and w["hit_days"] / w["seen_days"] >= 0.5 for w in craving["windows"])
    assert craving["days_used"] == 5 and craving["smoothing_minutes"] in (25.0, 40.0, 60.0, 90.0)

    # Alerts only: check-ins stop, and a slip check-in follows each craving window.
    s = client.post("/api/schedule", json={"user_id": u, "learning_enabled": False}).json()
    assert s["learning_enabled"] is False and s["intervention_enabled"] is True
    up = client.get(f"/api/dashboard/{u}").json()["notifications"]["upcoming"]
    assert {n["kind"] for n in up} == {"craving_alert", "slip_checkin"}

    # Check-ins only again: alerts off, learning back on.
    s = client.post("/api/schedule", json={"user_id": u, "learning_enabled": True, "intervention_enabled": False}).json()
    up = client.get(f"/api/dashboard/{u}").json()["notifications"]["upcoming"]
    assert {n["kind"] for n in up} == {"checkin"}


def test_intervention_blocked_until_learned(client):
    u = uid()
    start(client, u)
    r = client.post("/api/schedule", json={"user_id": u, "intervention_enabled": True})
    assert r.status_code == 409
    # turning it off (or touching learning) is always allowed
    assert client.post("/api/schedule", json={"user_id": u, "intervention_enabled": False}).status_code == 200


def test_schedule_windows_validation_and_switch_off_on(client, clock):
    u = uid()
    start(client, u)
    overlap = {"user_id": u, "mode": "windows", "windows": [{"start": "14:00", "end": "15:30"}, {"start": "15:00", "end": "16:00"}]}
    assert client.post("/api/schedule", json=overlap).status_code == 422
    ok = {"user_id": u, "mode": "windows", "windows": [{"start": "17:00", "end": "18:00"}, {"start": "14:00", "end": "15:00"}]}
    s = client.post("/api/schedule", json=ok).json()
    assert [w["start"] for w in s["windows"]] == ["14:00", "17:00"]
    up = client.get(f"/api/dashboard/{u}").json()["notifications"]["upcoming"]
    assert {n["at"][11:16] for n in up} == {"15:00", "18:00"}  # asked at the end of each window

    off = client.post("/api/schedule", json={"user_id": u, "learning_enabled": False}).json()
    assert off["learning_enabled"] is False and off["intervention_enabled"] is False  # both off = paused
    assert client.get(f"/api/dashboard/{u}").json()["notifications"]["upcoming"] == []
    back = client.post("/api/schedule", json={"user_id": u, "learning_enabled": True}).json()
    assert back["learning_enabled"] is True and back["mode"] == "windows"  # schedule kept while off


def test_missed_checkins_become_due_prompts(client, clock):
    u = uid()
    start(client, u)
    clock.set(datetime(2026, 3, 2, 12, 30))
    due = client.get(f"/api/dashboard/{u}").json()["notifications"]["due"]
    assert [p["period_start"][11:16] for p in due] == ["10:00", "08:00"]  # newest first; vape started 07:00
    checkin(client, u, datetime(2026, 3, 2, 8), datetime(2026, 3, 2, 12), 0)
    assert client.get(f"/api/dashboard/{u}").json()["notifications"]["due"] == []


def test_new_vape_uses_learned_capacity_and_ladder(client, clock):
    u = uid()
    start(client, u, target_days=5)
    log_days(client, clock, u, datetime(2026, 3, 2), days=1)
    clock.set(datetime(2026, 3, 7, 9, 0))  # 5 days later it ran out
    r = start(client, u, previous_vape="empty").json()
    assert r["usage"]["capacity_source"] == "last_vapes"
    assert r["usage"]["capacity_puffs"] < 5000
    assert r["history"][0]["ran_out"] is True and r["history"][0]["reached_target"] is True
    assert r["device"]["target_days"] == 8  # reached 5 days -> next goal +3


def test_insights_are_bounded_and_monotonic(client, clock):
    light, heavy = uid(), uid()
    start(client, light)
    start(client, heavy)
    log_days(client, clock, light, datetime(2026, 3, 2), days=2, heavy=6, light=2)
    log_days(client, clock, heavy, datetime(2026, 3, 2), days=2, heavy=80, light=30)
    a = client.get(f"/api/dashboard/{light}").json()["insights"]
    b = client.get(f"/api/dashboard/{heavy}").json()["insights"]
    assert 0 <= a["lung"]["loss_pct"] < b["lung"]["loss_pct"] <= 40
    assert a["cohort"]["percentile"] < b["cohort"]["percentile"]
    assert b["lung"]["drivers"][0]["feature"] == "daily_puffs"


def test_news_feed_ranks_library(client, clock):
    u = uid()
    start(client, u)
    log_days(client, clock, u, datetime(2026, 3, 2), days=1, heavy=40, light=10)
    feed = client.get(f"/api/news/{u}").json()
    assert feed["today"] and feed["articles"] and feed["corpus_size"] >= 10
    assert sum(a["is_today"] for a in feed["articles"]) == 1
    assert feed["signals"]
