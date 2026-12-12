"""Web Push: due notifications go out once per device; dead subscriptions are dropped."""
from core.database import PushSubscription, SessionLocal
from domain.push_service import PushService
from domain.test_profile import create_test_profile
from ml.facade import AnalyticsFacade
from schemas import SeedProfileRequest


def _profile(session, name):
    return create_test_profile(
        session, SeedProfileRequest(username=name, password="password123", starts_in_minutes=-5), lambda t: AnalyticsFacade(session, t)
    )


def test_test_profile_learns_a_craving_time_now_and_alert_is_pushed_once():
    s = SessionLocal()
    out = _profile(s, "push_once")
    assert out.craving_times, "the seeded answers should teach a craving time"
    sent = []
    push = PushService(s, sender=lambda sub, p: sent.append(p) or "ok")
    push.subscribe(out.user_id, "https://push.example/a", "p" * 20, "a" * 8)

    assert push.tick()["sent"] == 1
    assert sent[0]["data"]["kind"] == "craving_alert"
    assert sent[0]["body"].startswith("Don't vape.") and "Finish problem set 4" in sent[0]["body"]
    assert push.tick()["sent"] == 0  # already handled: no repeat
    s.close()


def test_expired_subscription_is_removed():
    s = SessionLocal()
    out = _profile(s, "push_gone")
    push = PushService(s, sender=lambda sub, p: "gone")
    push.subscribe(out.user_id, "https://push.example/b", "p" * 20, "a" * 8)
    push.tick()
    assert s.get(PushSubscription, "https://push.example/b") is None
    s.close()


def test_same_browser_moves_to_the_profile_it_logs_into():
    s = SessionLocal()
    a, b = _profile(s, "push_move_a"), _profile(s, "push_move_b")
    sent = []
    push = PushService(s, sender=lambda sub, p: sent.append(sub.user_id) or "ok")
    push.subscribe(a.user_id, "https://push.example/c", "p" * 20, "a" * 8)
    push.tick()
    push.subscribe(b.user_id, "https://push.example/c", "p" * 20, "a" * 8)
    push.tick()
    assert sent == [a.user_id, b.user_id]
    assert push.devices(a.user_id) == 0 and push.devices(b.user_id) == 1
    s.close()


def test_push_routes_without_keys_and_admin_route_hidden(client):
    assert client.get("/api/push/config").json()["enabled"] is False
    assert client.post("/api/push/tick").json()["sent"] == 0
    r = client.post("/api/admin/test-profile", json={"username": "x_admin", "password": "password123"})
    assert r.status_code == 404
