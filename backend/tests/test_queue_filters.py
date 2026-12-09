"""Фильтры очереди: поиск и «только с контактом», те же — в выгрузке Excel."""

from io import BytesIO

import pytest
from openpyxl import load_workbook
from sqlalchemy import delete

from app.db import Template

DOC = "Миловзорова Арина Романовна"


@pytest.fixture
def three(add_visit, client):
    add_visit("Свежий Сергей", "2026-09-30", [("Лечение кариеса", DOC, 3000)])  # задаёт дату среза, сам не в очереди
    ids = {name: add_visit(f"{name} Пациент", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment=comment)
           for name, comment in (("Иванов", "Рекомендована профессиональная гигиена"),
                                 ("Петров", "Рекомендована профессиональная гигиена"),
                                 ("Сидоров", "Презентация плана лечения"))}
    client.patch(f"/api/patients/{ids['Иванов']}", json={"phone": "+7 916 111-11-11", "marketing_consent": True})
    client.patch(f"/api/patients/{ids['Петров']}", json={"phone": "+7 916 222-22-22"})
    client.patch(f"/api/patients/{ids['Сидоров']}", json={"phone": "+7 916 333-33-33", "marketing_consent": True})
    return ids


def names(r):
    return sorted(i["last_name"] for i in r.json()["items"])


def test_ready_only_patients_with_phone_and_consent(client, three):
    everyone = client.get("/api/queue").json()
    assert everyone["total"] == 3 and everyone["ready_total"] == 1
    r = client.get("/api/queue", params={"ready": "true"})
    assert names(r) == ["Иванов"] and r.json()["total"] == 1


def test_patient_without_template_is_ready_for_own_message(client, three, session_factory):
    """Повод подтверждён, телефон и согласие есть, шаблона нет — менеджер пишет сам, пациент готов к контакту."""
    pid = three["Иванов"]
    segment = client.get(f"/api/patients/{pid}/recommendations").json()["primary_segment"]
    with session_factory() as s:
        s.execute(delete(Template).where(Template.segment == segment))
        s.commit()
    assert client.get(f"/api/patients/{pid}/recommendations").json()["status"] == "no_template"
    ready = client.get("/api/queue", params={"ready": "true"}).json()
    assert [(i["patient_id"], i["status"]) for i in ready["items"]] == [(pid, "no_template")]
    today = client.get("/api/today").json()
    assert today["ready"] == 1 and [p["patient_id"] for p in today["top"]] == [pid]
    assert client.get("/api/queue/next", params={"after": 0, "ready": "true"}).json()["patient_id"] == pid


def test_search_in_queue(client, three):
    assert names(client.get("/api/queue", params={"q": "петров"})) == ["Петров"]
    assert names(client.get("/api/queue", params={"q": "8 916 222"})) == ["Петров"]
    assert client.get("/api/queue", params={"q": "петров", "ready": "true"}).json()["total"] == 0


def test_export_respects_filters(client, three):
    r = client.get("/api/queue/export", params={"q": "иванов", "ready": "true"})
    rows = list(load_workbook(BytesIO(r.content)).active.iter_rows(values_only=True))
    assert [row[0] for row in rows[1:]] == ["Иванов Пациент"]


def test_review_only_is_visible_in_queue_and_matches_card(client, three):
    pid = three["Сидоров"]
    params = {"segment": "needs_review"}
    queue = client.get("/api/queue", params=params).json()
    card = client.get(f"/api/patients/{pid}/recommendations").json()
    assert queue["as_of"] == card["as_of"] == "2026-09-30"
    [row] = queue["items"]
    assert row["patient_id"] == pid
    assert row["status"] == card["status"] == "needs_review"
    assert row["primary_segment"] == card["primary_segment"] is None
    assert row["reason"] == card["review_reason"]
    assert card["segments"] == []  # без подтверждённого повода карточка всё равно видна на сверке
    assert client.get("/api/queue", params=params | {"ready": True}).json()["total"] == 0
    assert client.get("/api/today").json()["ready"] == 1
    export = client.get("/api/queue/export", params=params)
    assert load_workbook(BytesIO(export.content)).active["D2"].value == "Требуется сверка"


def test_card_offers_only_primary_topic_even_when_other_topic_has_template(client, add_visit, monkeypatch):
    pid = add_visit("Разовый Пациент", "2026-01-01", [("Осмотр", DOC, 100)])
    add_visit("Свежий Пациент", "2026-09-18", [("Осмотр", DOC, 10000)])
    monkeypatch.setenv("ILFA_DECISION_ENABLED", "1")

    def unexpected_http(*args, **kwargs):
        pytest.fail("Чтение карточки вызвало модель")

    monkeypatch.setattr("app.decision.httpx.AsyncClient", unexpected_http)
    params = {"as_of": "2026-09-20"}
    [row] = client.get("/api/queue", params=params).json()["items"]
    card = client.get(f"/api/patients/{pid}/recommendations", params=params).json()
    assert row["status"] == card["status"] == "ready"
    assert row["primary_segment"] == card["primary_segment"] == "one_time"
    assert row["other_segments"] == ["lapsed"]
    assert [item["segment"] for item in card["recommendations"]] == ["one_time"]

    template_id = card["recommendations"][0]["template_id"]
    assert client.delete(f"/api/templates/{template_id}").status_code == 204
    [row] = client.get("/api/queue", params=params).json()["items"]
    card = client.get(f"/api/patients/{pid}/recommendations", params=params).json()
    assert row["status"] == card["status"] == "no_template"
    assert row["primary_segment"] == card["primary_segment"] == "one_time"
    assert card["recommendations"] == []
