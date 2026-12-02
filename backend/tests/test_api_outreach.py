from datetime import date

import pytest

from app import importer, telegram
from app.decision import choose_templates
from app.parser import ParsedItem, ParsedVisit

DOC = "Миловзорова Арина Романовна"


@pytest.fixture
def ivanov(add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)], sex="M")
    return add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)],
                     comment="Презентация плана лечения", sex="M")


def allow_contact(client, pid):
    client.patch(f"/api/patients/{pid}", json={"phone": "+7 916 000 00 00", "marketing_consent": True})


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


def test_recommendations_render_text(client, add_visit):
    pid = add_visit("Иванов Иван", "2026-02-01", [("Профессиональная гигиена", DOC, 5000)])
    add_visit("Другой Пациент", "2026-09-29", [("Осмотр", DOC, 6000)])
    r = client.get(f"/api/patients/{pid}/recommendations", params={"as_of": "2026-09-30"}).json()
    assert r["status"] == "ready" and r["decision_source"] == "rules"
    assert r["segments"][0]["code"] == "hygiene_due"
    top = r["recommendations"][0]
    assert top["segment"] == "hygiene_due" and "Иван" in top["text"] and "{" not in top["text"]
    evidence = r["segments"][0]["evidence"][0]
    assert evidence["visit_number"] == "1" and evidence["visit_date"] == "2026-02-01"


def test_unconfirmed_plan_preempts_model_and_get_has_no_contact_side_effects(client, ivanov, monkeypatch):
    async def unreachable(*args):
        pytest.fail("Модель вызвана до ручной сверки")

    monkeypatch.setattr("app.routes.outreach.choose_templates", unreachable)
    for _ in range(2):
        result = client.get(f"/api/patients/{ivanov}/recommendations", params={"as_of": "2026-09-30"}).json()
        assert result["status"] == "needs_review" and result["recommendations"] == []
        assert result["review_reason"] and result["review_evidence"][0]["visit_number"] == "2"
    assert client.get(f"/api/patients/{ivanov}/communications").json() == []
    assert client.get("/api/tasks/summary").json()["due"] == 0


def test_import_updates_recommendation_and_replacing_receipt_restores_it(client, add_visit, monkeypatch):
    pid = add_visit("Тестов Пациент", "2026-06-01", comment="Рекомендована профессиональная гигиена.")
    add_visit("Сосед Пациент", "2026-07-01", [("Профессиональная гигиена", "Врач Один", 4000)])
    url = f"/api/patients/{pid}/recommendations"
    params = {"as_of": "2026-09-30"}

    def segments_at(cutoff):
        response = client.get(url, params={"as_of": cutoff})
        assert response.status_code == 200
        return {segment["code"]: segment for segment in response.json()["segments"]}

    assert segments_at(params["as_of"])["unfinished"]["evidence"][0]["visit_number"] == "1"
    receipt = ParsedVisit(100, date(2026, 8, 1), "Тестов", "Пациент", None, None, None, [
        ParsedItem("Профессиональная гигиена", "Врач Один", 1, 1000, 1000),
        ParsedItem("Осмотр", "Врач Два", 2, 200, 400),
    ])
    monkeypatch.setattr(importer, "parse_visit", lambda content: receipt)

    def upload():
        response = client.post("/api/import", files={"files": ("test.xls", b"fixture", "application/vnd.ms-excel")})
        assert response.status_code == 200
        return response.json()

    assert upload()["created"] == 1
    assert "unfinished" not in segments_at(params["as_of"])
    assert upload()["updated"] == 1
    card = client.get(f"/api/patients/{pid}").json()
    assert card["visits_count"] == 2 and card["ltv"] == 1400
    assert [item["doctor"] for item in card["visits"][0]["items"]] == ["Врач Один", "Врач Два"]
    assert card["visits"][1]["items"] == [] and card["sex"] is None
    assert "unfinished" in segments_at("2026-07-31")

    receipt.items = [ParsedItem("Осмотр", "Врач Два", 1, 200, 200)]
    assert upload()["updated"] == 1
    card = client.get(f"/api/patients/{pid}").json()
    assert card["visits_count"] == 2 and card["ltv"] == 200
    assert len(card["visits"][0]["items"]) == 1 and card["visits"][0]["comment"] is None
    assert "unfinished" in segments_at(params["as_of"])


def test_unconfirmed_booking_template_is_excluded_before_model(client, add_visit, monkeypatch):
    pid = add_visit("Тестов Пациент", "2026-02-01", [("Профессиональная гигиена", DOC, 5000)])
    response = client.post("/api/templates", json={
        "title": "Напоминание", "body": "Здравствуйте, {имя}! Вы уже записаны на осмотр.", "segment": "hygiene_due",
    })
    assert response.status_code == 201
    excluded = response.json()["id"]

    async def capture(features, templates):
        assert excluded not in {template["id"] for template in templates}
        return await choose_templates(features, templates)

    monkeypatch.setattr("app.routes.outreach.choose_templates", capture)
    result = client.get(f"/api/patients/{pid}/recommendations", params={"as_of": "2026-09-30"}).json()
    assert result["recommendations"] and excluded not in {item["template_id"] for item in result["recommendations"]}


def test_manual_communication_leaves_queue_and_lands_in_journal(client, ivanov):
    allow_contact(client, ivanov)
    r = client.post(f"/api/patients/{ivanov}/communications",
                    json={"channel": "manual", "text": "Здравствуйте!", "segment": "unfinished"})
    assert r.status_code == 201 and r.json()["status"] == "sent"
    assert client.get("/api/queue").json()["total"] == 0
    j = client.get("/api/communications").json()
    assert j["total"] == 1 and j["stats"]["sent"] == 1 and j["items"][0]["patient_name"] == "Иванов Иван"
    assert len(client.get(f"/api/patients/{ivanov}/communications").json()) == 1


def test_telegram_not_configured_records_failure(client, ivanov, monkeypatch):
    allow_contact(client, ivanov)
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

    allow_contact(client, ivanov)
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


def test_contact_requires_consent_and_phone(client, ivanov):
    body = {"channel": "manual", "text": "Здравствуйте!"}
    r = client.post(f"/api/patients/{ivanov}/communications", json=body)
    assert r.status_code == 422 and "согласия" in r.json()["detail"]
    client.patch(f"/api/patients/{ivanov}", json={"marketing_consent": True})
    r = client.post(f"/api/patients/{ivanov}/communications", json=body)
    assert r.status_code == 422 and "телефон" in r.json()["detail"].lower()
    assert client.get("/api/queue").json()["total"] == 1


def test_blank_text_rejected(client, ivanov):
    allow_contact(client, ivanov)
    assert client.post(f"/api/patients/{ivanov}/communications", json={"text": "   "}).status_code == 422


def test_telegram_non_json_answer_is_recorded_as_failure(client, ivanov, monkeypatch):
    class Resp:
        status_code, text = 200, "<html>proxy</html>"

        def json(self):
            raise ValueError("not json")

    allow_contact(client, ivanov)
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "t")
    monkeypatch.setenv("TELEGRAM_CHAT_ID", "1")
    monkeypatch.setattr(telegram.httpx, "post", lambda *a, **k: Resp())
    r = client.post(f"/api/patients/{ivanov}/communications", json={"channel": "telegram", "text": "Привет"})
    assert r.status_code == 201 and r.json()["status"] == "failed"


def test_return_counted_only_for_later_visit(client, ivanov, add_visit):
    allow_contact(client, ivanov)
    client.post(f"/api/patients/{ivanov}/communications", json={"text": "Первое"})
    client.post(f"/api/patients/{ivanov}/communications", json={"text": "Второе"})
    assert client.get("/api/communications").json()["stats"]["returned"] == 0
    add_visit("Иванов Иван", "2099-01-01", [("Лечение кариеса", DOC, 5000)])
    stats = client.get("/api/communications").json()["stats"]
    assert stats["returned"] == 1 and stats["conversion"] == 1.0  # считаем по пациентам, а не по сообщениям
