"""Accounts: keep a profile across devices, and lock it to its owner once saved."""
from datetime import datetime

from tests.test_api import checkin, start, uid


def H(token):
    return {"Authorization": f"Bearer {token}"}


def test_register_keeps_data_and_login_on_another_device(client, clock):
    u = uid()
    start(client, u)
    clock.set(datetime(2026, 3, 2, 10, 1))
    assert checkin(client, u, datetime(2026, 3, 2, 8), datetime(2026, 3, 2, 10), 5).status_code == 200

    r = client.post("/api/auth/register", json={"user_id": u, "username": "Madhav_Test", "password": "correct horse"})
    assert r.status_code == 200, r.text
    first = r.json()
    assert first["user_id"] == u and first["username"] == "madhav_test" and first["token"]

    # "another device": logs in and gets the same profile, with the same data
    r = client.post("/api/auth/login", json={"username": "MADHAV_TEST", "password": "correct horse"})
    assert r.status_code == 200
    second = r.json()
    assert second["user_id"] == u and second["token"] != first["token"]
    d = client.get(f"/api/dashboard/{u}", headers=H(second["token"]))
    assert d.status_code == 200 and d.json()["taper"]["usage"]["logged_puffs"] == 5
    assert client.get("/api/auth/me", headers=H(second["token"])).json()["username"] == "madhav_test"


def test_saved_profile_needs_its_token(client):
    u, other = uid(), uid()
    start(client, u)
    start(client, other)
    tok = client.post("/api/auth/register", json={"user_id": u, "username": "owner1", "password": "password123"}).json()["token"]
    other_tok = client.post("/api/auth/register", json={"user_id": other, "username": "owner2", "password": "password123"}).json()["token"]

    assert client.get(f"/api/dashboard/{u}").status_code == 401  # id alone is no longer enough
    assert client.get(f"/api/dashboard/{u}", headers=H(other_tok)).status_code == 401  # someone else's token
    assert client.get(f"/api/todos/{u}", headers=H("garbage")).status_code == 401
    assert client.post("/api/todos", json={"user_id": u, "title": "x", "deadline": "5 PM", "consequence": "y"}).status_code == 401
    assert client.get(f"/api/dashboard/{u}", headers=H(tok)).status_code == 200

    # logout kills that token
    assert client.post("/api/auth/logout", headers=H(tok)).status_code == 204
    assert client.get(f"/api/dashboard/{u}", headers=H(tok)).status_code == 401


def test_register_and_login_validation(client):
    u, v = uid(), uid()
    start(client, u)
    reg = lambda **kw: client.post("/api/auth/register", json={"user_id": u, "username": "dupe_name", "password": "password123", **kw})
    assert reg(password="short").status_code == 422
    assert reg(username="bad name!").status_code == 422
    tok = reg().json()["token"]
    assert reg(username="another1").status_code == 401  # already saved: needs the owner's token...
    assert client.post(
        "/api/auth/register", json={"user_id": u, "username": "another1", "password": "password123"}, headers=H(tok)
    ).status_code == 409  # ...and even the owner can't add a second account
    start(client, v)
    assert client.post("/api/auth/register", json={"user_id": v, "username": "dupe_name", "password": "password123"}).status_code == 409
    assert client.post("/api/auth/login", json={"username": "dupe_name", "password": "wrong-pass"}).status_code == 401
    assert client.post("/api/auth/login", json={"username": "nobody_here", "password": "password123"}).status_code == 401


def test_register_before_any_vape(client):
    u = uid()
    r = client.post("/api/auth/register", json={"user_id": u, "username": "fresh_user", "password": "password123"})
    assert r.status_code == 200
    tok = r.json()["token"]
    assert start(client, u, headers=H(tok)).status_code == 200


def test_change_password(client):
    u = "pwchange_user_01"
    tok = client.post("/api/auth/register", json={"user_id": u, "username": "pw_changer", "password": "old-password"}).json()["token"]
    change = lambda **kw: client.post("/api/auth/password", json=kw, headers=H(tok))
    assert change(current_password="wrong-one", new_password="Madhu@22102007").status_code == 401
    assert change(current_password="old-password", new_password="short").status_code == 422
    assert change(current_password="old-password", new_password="Madhu@22102007").status_code == 204
    login = lambda pw: client.post("/api/auth/login", json={"username": "pw_changer", "password": pw}).status_code
    assert login("old-password") == 401 and login("Madhu@22102007") == 200
    assert client.get("/api/auth/me", headers=H(tok)).status_code == 200  # still signed in
    assert client.post("/api/auth/password", json={"current_password": "x", "new_password": "longenough"}).status_code == 401
