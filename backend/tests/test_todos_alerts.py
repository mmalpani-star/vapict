"""To-do redirect: task CRUD/ordering and the composed peak-craving alert copy."""
from datetime import datetime

from domain.craving_alert import AlertContext, CravingAlertComposer
from schemas import TodoOut
from tests.test_api import checkin, log_days, start, uid


def todo(title="Finish problem set 4", deadline="8:00 PM", consequence="I lose 2 hours of sleep tonight", id=7):
    return TodoOut(id=id, title=title, deadline=deadline, consequence=consequence, completed=False, created_at="2026-03-02T07:00:00Z")


# --------------------------------------------------------------------------- #
# Composer: exact copy for each case
# --------------------------------------------------------------------------- #
def test_alert_copy_overusing_with_task():
    a = CravingAlertComposer().compose(AlertContext(True, 2.5, 7, todo()))
    assert a.body == (
        "Don't vape. At this rate your vape runs out in 2.5 days. "
        "Focus on Finish problem set 4, due 8:00 PM, or you'll lose 2 hours of sleep tonight."
    )
    assert a.warning == "Don't vape. At this rate your vape runs out in 2.5 days."
    assert a.consequence == "lose 2 hours of sleep tonight"
    assert a.next_todo_id == 7 and a.is_overusing and a.projected_days_left == 2.5


def test_alert_copy_on_pace_and_consequence_phrasing():
    c = CravingAlertComposer()
    assert c.compose(AlertContext(False, 6, 7, todo())).body == (
        "Don't vape. You're on track for your 7-day goal. "
        "Focus on Finish problem set 4, due 8:00 PM, or you'll lose 2 hours of sleep tonight."
    )
    late = c.compose(AlertContext(False, 6, 7, todo(deadline="Tonight before midnight", consequence="I'm late for class")))
    assert late.body.endswith("due tonight before midnight, or you'll be late for class.")


def test_alert_copy_without_tasks_falls_back():
    c = CravingAlertComposer()
    over = c.compose(AlertContext(True, 0.4, 10, None))
    assert over.body == (
        "Don't vape. At this rate your vape runs out in less than a day. "
        "Get up, drink some water and wait 5 minutes. The urge will pass."
    )
    assert over.next_todo_id is None and over.consequence is None
    # days left are projected to when the alert fires
    assert c.compose(AlertContext(True, 3.0, 7, None), hours_from_now=24).projected_days_left == 2.0


def test_praise_after_no():
    c = CravingAlertComposer()
    assert c.praise(todo()) == "Good! Focus on Finish problem set 4, due 8:00 PM, so you don't lose 2 hours of sleep tonight."
    assert c.praise(todo(consequence="I'm late")).endswith("so you aren't late.")
    assert c.praise(None).startswith("Good!")


def test_no_checkin_returns_praise_and_yes_does_not(client, clock):
    u = uid()
    start(client, u)
    clock.set(datetime(2026, 3, 2, 10, 1))
    r = checkin(client, u, datetime(2026, 3, 2, 8), datetime(2026, 3, 2, 10), 0)
    assert r.json()["message"] == "Good! Focus on Finish problem set 4, due 8:00 PM, so you don't lose 2 hours of sleep tonight."
    clock.set(datetime(2026, 3, 2, 12, 1))
    r = checkin(client, u, datetime(2026, 3, 2, 10), datetime(2026, 3, 2, 12), 4)
    assert r.json()["message"] is None


def test_successful_days_counted_per_user(client, clock):
    light, heavy = uid(), uid()
    start(client, light, target_days=7)
    start(client, heavy, target_days=7)
    log_days(client, clock, light, datetime(2026, 3, 2), days=4, heavy=4, light=1)
    log_days(client, clock, heavy, datetime(2026, 3, 2), days=4, heavy=80, light=30)
    clock.set(datetime(2026, 3, 6, 12))
    t_light = client.get(f"/api/dashboard/{light}").json()["taper"]
    t_heavy = client.get(f"/api/dashboard/{heavy}").json()["taper"]
    assert t_light["tracked_days"] == 4 and t_light["successful_days"] == 4 and t_light["streak"] == 4
    assert t_heavy["tracked_days"] == 4 and t_heavy["successful_days"] < 4
    assert t_light["days"][-1]["success"] is None  # today is still in progress


# --------------------------------------------------------------------------- #
# TodoService through the API
# --------------------------------------------------------------------------- #
def test_new_profile_gets_two_starter_tasks_once(client):
    u = uid()
    start(client, u)
    first = client.get(f"/api/todos/{u}").json()
    assert [t["title"] for t in first] == ["Finish problem set 4", "Send the project update email"]  # 8 PM before midnight
    for t in first:
        assert client.delete(f"/api/todos/{t['id']}", params={"user_id": u}).status_code == 204
    start(client, u, previous_vape="not_empty")  # a second vape must not re-seed
    assert client.get(f"/api/todos/{u}").json() == []


def test_todo_crud_ordering_and_ownership(client):
    u, other = uid(), uid()
    start(client, u)
    start(client, other)
    for t in client.get(f"/api/todos/{u}").json():
        client.delete(f"/api/todos/{t['id']}", params={"user_id": u})

    add = lambda **kw: client.post("/api/todos", json={"user_id": u, **kw})
    late = add(title="Gym", deadline="9 PM", consequence="I lose my streak").json()
    none = add(title="Call mum", deadline="Sunday", consequence="she worries").json()
    soon = add(title="Lab report", deadline="11:30 AM", consequence="or else lose 10% of the grade.").json()
    assert soon["consequence"] == "lose 10% of the grade"  # cleaned for the alert sentence
    assert add(title="   ", deadline="9 PM", consequence="x").status_code == 422
    assert add(title="Essay").status_code == 422  # deadline and consequence are required
    assert add(title="Essay", deadline="5 PM", consequence="  ").status_code == 422

    order = [t["title"] for t in client.get(f"/api/todos/{u}").json()]
    assert order == ["Lab report", "Gym", "Call mum"]

    done = client.patch(f"/api/todos/{soon['id']}/toggle", json={"user_id": u}).json()
    assert done["completed"] is True
    order = [(t["title"], t["completed"]) for t in client.get(f"/api/todos/{u}").json()]
    assert order[0] == ("Gym", False) and order[-1] == ("Lab report", True)  # done tasks sink

    # another user can't touch it
    assert client.patch(f"/api/todos/{late['id']}/toggle", json={"user_id": other}).status_code == 404
    assert client.delete(f"/api/todos/{none['id']}", params={"user_id": other}).status_code == 404


def test_dashboard_alerts_carry_composed_copy_and_refresh(client, clock):
    u = uid()
    start(client, u)
    log_days(client, clock, u, datetime(2026, 3, 2), days=5)
    assert client.post("/api/schedule", json={"user_id": u, "intervention_enabled": True}).status_code == 200

    d = client.get(f"/api/dashboard/{u}").json()
    first_task = d["todos"][0]
    preview = d["notifications"]["composed_craving_alert"]
    assert preview["next_todo_id"] == first_task["id"]
    assert "Focus on Finish problem set 4, due 8:00 PM, or you'll lose 2 hours of sleep tonight." in preview["body"]
    assert preview["body"].startswith("Don't vape.")
    alerts = [n for n in d["notifications"]["upcoming"] if n["kind"] == "craving_alert"]
    assert alerts and all(n["next_todo_id"] == first_task["id"] and "Focus on Finish problem set 4" in n["body"] for n in alerts)

    # finishing the task moves the alert onto the next one, with new ids so the phone replaces them
    client.patch(f"/api/todos/{first_task['id']}/toggle", json={"user_id": u, "completed": True})
    d2 = client.get(f"/api/dashboard/{u}").json()
    alerts2 = [n for n in d2["notifications"]["upcoming"] if n["kind"] == "craving_alert"]
    assert all("Send the project update email, due tonight before midnight" in n["body"] for n in alerts2)
    assert {n["id"] for n in alerts}.isdisjoint({n["id"] for n in alerts2})
