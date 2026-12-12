"""'Was this a craving time for you?': answers are stored and change the craving model."""
from datetime import datetime

from tests.test_api import log_days, start, uid


def _craving(client, u):
    return client.get(f"/api/dashboard/{u}").json()["insights"]["craving"]


def _answer(client, u, day, w, accurate):
    return client.post(
        "/api/craving/feedback",
        json={"user_id": u, "day": day, "start_minute": w["start_minute"], "end_minute": w["end_minute"], "accurate": accurate},
    )


def test_prompt_asks_about_the_latest_craving_time_once(client, clock):
    u = uid()
    start(client, u, target_days=7)
    log_days(client, clock, u, datetime(2026, 3, 2), days=5)  # clock ends 2026-03-06 23:01 UTC
    c = _craving(client, u)
    p = c["feedback_prompt"]
    evening = max(c["windows"], key=lambda w: w["start_minute"])
    assert p["day"] == "2026-03-06" and p["start_minute"] == evening["start_minute"] and p["when"] == "today"

    assert _answer(client, u, p["day"], p, True).status_code == 204
    c = _craving(client, u)
    assert c["feedback_yes"] == 1 and c["feedback_total"] == 1
    assert max(c["windows"], key=lambda w: w["start_minute"])["confirmed"] == 1
    # the evening one is answered, so it now asks about the afternoon one
    afternoon = min(c["windows"], key=lambda w: w["start_minute"])
    assert c["feedback_prompt"]["start_minute"] == afternoon["start_minute"]

    # answering again changes the answer instead of adding one
    assert _answer(client, u, p["day"], p, False).status_code == 204
    c = _craving(client, u)
    assert c["feedback_yes"] == 0 and c["feedback_total"] == 1


def test_a_craving_time_you_keep_saying_no_to_is_dropped(client, clock):
    u = uid()
    start(client, u, target_days=7)
    log_days(client, clock, u, datetime(2026, 3, 2), days=5)
    c = _craving(client, u)
    evening = max(c["windows"], key=lambda w: w["start_minute"])
    clock.set(datetime(2026, 3, 6, 23, 30))
    # the user says the evening prediction was wrong on every day it could be judged (last 2 days allowed)
    for day in ("2026-03-04", "2026-03-05", "2026-03-06"):
        assert _answer(client, u, day, evening, False).status_code == 204
    c = _craving(client, u)
    starts = [w["start_minute"] for w in c["windows"]]
    # 3 "no" answers out of 5 observed days: below the 50% recurrence bar, so it's gone
    assert evening["start_minute"] not in starts
    assert any(abs(s - 14 * 60) <= 60 for s in starts)  # the afternoon one, never denied, stays


def test_feedback_validation(client, clock):
    u = uid()
    start(client, u, target_days=7)
    log_days(client, clock, u, datetime(2026, 3, 2), days=5)
    w = {"start_minute": 1200, "end_minute": 1320}
    assert _answer(client, u, "2026-02-20", w, True).status_code == 422  # too old
    assert _answer(client, u, "2026-03-09", w, True).status_code == 422  # in the future
    assert _answer(client, "u_nobody_00000000", "2026-03-06", w, True).status_code == 404
