"""Сотрудники в интерфейсе администратора."""

from fastapi.testclient import TestClient

from app.main import app


def login(name, password):
    c = TestClient(app)
    return c, c.post("/api/auth/login", json={"login": name, "password": password}).status_code


def test_only_admin(manager_client):
    assert manager_client.get("/api/users").status_code == 403
    assert manager_client.post("/api/users", json={"login": "x", "name": "X", "role": "manager", "password": "12345678"}).status_code == 403


def test_create_and_validate(client):
    r = client.post("/api/users", json={"login": " Anna ", "name": "Анна", "role": "manager", "password": "anna-pass-1"})
    assert r.status_code == 201 and r.json()["login"] == "anna" and r.json()["active"] is True
    assert login("anna", "anna-pass-1")[1] == 200
    assert client.post("/api/users", json={"login": "anna", "name": "Анна 2", "role": "manager", "password": "12345678"}).status_code == 409
    assert client.post("/api/users", json={"login": "bob", "name": "Боб", "role": "manager", "password": "short"}).status_code == 422
    assert client.post("/api/users", json={"login": "bob", "name": "Боб", "role": "boss", "password": "12345678"}).status_code == 422
    assert client.post("/api/users", json={"login": "анна", "name": "Анна", "role": "manager", "password": "12345678"}).status_code == 422
    assert any(u["login"] == "anna" for u in client.get("/api/users").json())


def test_password_change_and_disable(client):
    uid = client.post("/api/users", json={"login": "anna", "name": "Анна", "role": "manager", "password": "anna-pass-1"}).json()["id"]
    anna, _ = login("anna", "anna-pass-1")
    assert client.patch(f"/api/users/{uid}", json={"password": "anna-pass-2"}).status_code == 200
    assert anna.get("/api/auth/me").status_code == 401
    assert login("anna", "anna-pass-1")[1] == 401 and login("anna", "anna-pass-2")[1] == 200
    assert client.patch(f"/api/users/{uid}", json={"active": False}).json()["active"] is False
    assert login("anna", "anna-pass-2")[1] == 401
    assert client.patch(f"/api/users/{uid}", json={"active": True, "role": "admin", "name": "Анна П."}).json()["role"] == "admin"


def test_admin_cannot_lock_self_out(client):
    me = client.get("/api/auth/me").json()["id"]
    assert client.patch(f"/api/users/{me}", json={"active": False}).status_code == 409
    assert client.patch(f"/api/users/{me}", json={"role": "manager"}).status_code == 409
    assert client.patch(f"/api/users/{me}", json={"name": "Админ"}).status_code == 200


def test_own_password_change_keeps_current_session(client):
    me = client.get("/api/auth/me").json()["id"]
    assert client.patch(f"/api/users/{me}", json={"password": "new-admin-pass"}).status_code == 200
    assert client.get("/api/auth/me").status_code == 200
