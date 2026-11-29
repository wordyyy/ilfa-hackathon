import pytest

from app import telegram

DOC = "Миловзорова Арина Романовна"


@pytest.fixture
def ivanov(add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)], sex="M")
    return add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)],
                     comment="Презентация плана лечения", sex="M")


def test_update_patient_normalizes_phone(client, ivanov):
    r = client.patch(f"/api/patients/{ivanov}", json={"phone": "8 (916) 123-45-67", "marketing_consent": True})
    assert r.status_code == 200
    assert r.json()["phone"] == "+79161234567" and r.json()["marketing_consent"] is True
    assert client.patch(f"/api/patients/{ivanov}", json={"phone": "123"}).status_code == 422


def test_queue_and_segments(client, ivanov):
    q = client.get("/api/queue").json()
    assert q["total"] == 1
    assert q["items"][0]["patient_id"] == ivanov and q["items"][0]["segment"] == "unfinished"
    segs = {s["code"]: s["count"] for s in client.get("/api/segments").json()["segments"]}
    assert segs["unfinished"] == 1 and sum(segs.values()) == 1


def test_recommendations_render_text(client, ivanov):
    r = client.get(f"/api/patients/{ivanov}/recommendations").json()
    assert r["segments"][0]["code"] == "unfinished"
    top = r["recommendations"][0]
    assert top["segment"] == "unfinished" and "Иван" in top["text"] and "{" not in top["text"]
    assert "Арина Романовна" in top["text"]


def test_manual_communication_leaves_queue_and_lands_in_journal(client, ivanov):
    r = client.post(f"/api/patients/{ivanov}/communications",
                    json={"channel": "manual", "text": "Здравствуйте!", "segment": "unfinished"})
    assert r.status_code == 201 and r.json()["status"] == "sent"
    assert client.get("/api/queue").json()["total"] == 0
    j = client.get("/api/communications").json()
    assert j["total"] == 1 and j["stats"]["sent"] == 1 and j["items"][0]["patient_name"] == "Иванов Иван"
    assert len(client.get(f"/api/patients/{ivanov}/communications").json()) == 1


def test_telegram_not_configured_records_failure(client, ivanov, monkeypatch):
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN", raising=False)
    monkeypatch.delenv("TELEGRAM_CHAT_ID", raising=False)
    r = client.post(f"/api/patients/{ivanov}/communications", json={"channel": "telegram", "text": "Привет"})
    assert r.json()["status"] == "failed" and "не настроен" in r.json()["error"]
    assert client.get("/api/queue").json()["total"] == 1  # неудачная отправка не убирает из очереди


def test_telegram_sends(client, ivanov, monkeypatch):
    sent = {}

    class Resp:
        status_code, text = 200, '{"ok":true}'

        def json(self):
            return {"ok": True}

    def fake_post(url, json, timeout):
        sent.update(url=url, **json)
        return Resp()

    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "test-token")
    monkeypatch.setenv("TELEGRAM_CHAT_ID", "42")
    monkeypatch.setattr(telegram.httpx, "post", fake_post)
    r = client.post(f"/api/patients/{ivanov}/communications", json={"channel": "telegram", "text": "Привет"})
    assert r.json()["status"] == "sent"
    assert sent["chat_id"] == "42" and "Иванов Иван" in sent["text"] and "Привет" in sent["text"]


def test_template_crud_and_validation(client):
    bad = {"title": "Т", "segment": "nope", "audience": "any", "body": "Текст"}
    assert client.post("/api/templates", json=bad).status_code == 422
    created = client.post("/api/templates", json=bad | {"segment": "lapsed"})
    assert created.status_code == 201
    tid = created.json()["id"]
    updated = client.put(f"/api/templates/{tid}", json=bad | {"segment": "lapsed", "title": "Новый"})
    assert updated.json()["title"] == "Новый"
    assert client.delete(f"/api/templates/{tid}").status_code == 204
    assert tid not in [t["id"] for t in client.get("/api/templates").json()]


def test_meta(client):
    m = client.get("/api/meta").json()
    assert "unfinished" in [s["code"] for s in m["segments"]]
    assert "имя" in [p["key"] for p in m["placeholders"]]
    assert "telegram" in m
