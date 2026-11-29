from app.auth import hash_password, verify_password

DOC = "Миловзорова Арина Романовна"


def test_password_hash_roundtrip():
    h = hash_password("секрет-123")
    assert h.startswith("pbkdf2$") and verify_password("секрет-123", h) and not verify_password("другой", h)


def test_requires_login(anon):
    assert anon.get("/api/patients").status_code == 401
    assert anon.get("/api/health").status_code == 200


def test_wrong_password(anon):
    r = anon.post("/api/auth/login", json={"login": "admin", "password": "nope"})
    assert r.status_code == 401 and "Неверный" in r.json()["detail"]


def test_me_and_logout(client):
    me = client.get("/api/auth/me").json()
    assert me["login"] == "admin" and me["role"] == "admin" and me["role_title"] == "Администратор"
    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").status_code == 401


def test_manager_cannot_edit_templates_or_import(manager_client):
    t = {"title": "Т", "segment": "lapsed", "audience": "any", "body": "Текст"}
    assert manager_client.get("/api/templates").status_code == 200
    assert manager_client.post("/api/templates", json=t).status_code == 403
    assert manager_client.post("/api/import", files={"files": ("a.xls", b"x")}).status_code == 403


def test_communication_records_author(client, add_visit):
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment="Презентация плана")
    client.patch(f"/api/patients/{pid}", json={"phone": "+7 916 000 00 00", "marketing_consent": True})
    r = client.post(f"/api/patients/{pid}/communications", json={"text": "Здравствуйте!"})
    assert r.json()["user_name"] == "Админ Тестовый"
    assert client.get("/api/communications").json()["items"][0]["user_name"] == "Админ Тестовый"
