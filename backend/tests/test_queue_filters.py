"""Фильтры, сроки и порядок очереди в интерфейсе, навигации и выгрузке."""

from datetime import UTC, datetime, timedelta
from io import BytesIO

import pytest
from openpyxl import load_workbook
from sqlalchemy import delete

from app.clock import clinic_today
from app.db import Communication, Patient, Task, Template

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


def test_restricted_only_patients_with_missing_phone_or_consent(client, three, session_factory):
    with session_factory() as session:
        # В старой базе пустой номер может храниться строкой. Он не даёт отправить сообщение.
        patient = session.get(Patient, three["Иванов"])
        patient.phone = ""
        session.commit()

    params = {"restricted": True}
    filtered = client.get("/api/queue", params=params)
    assert names(filtered) == ["Иванов", "Петров"]
    assert filtered.json()["ready_total"] == 0
    assert filtered.json()["restricted_total"] == 2  # сверка с телефоном и согласием — отдельный случай
    first, second = [row["patient_id"] for row in filtered.json()["items"]]
    assert client.get("/api/queue/next", params=params | {"after": 0}).json()["patient_id"] == first
    assert client.get("/api/queue/next", params=params | {"after": first}).json()["patient_id"] == second
    assert client.get("/api/queue/next", params=params | {"after": second}).json()["patient_id"] is None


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


def test_deadline_order_applies_before_pagination_and_excludes_closed_tasks(client, three, session_factory):
    ivanov, petrov, sidorov = three.values()
    today = clinic_today()
    overdue = today - timedelta(days=2)
    with session_factory() as session:
        overdue_task = Task(patient_id=petrov, title="Перезвонить", due_date=overdue)
        session.add_all([
            Task(patient_id=ivanov, title="Сегодня", due_date=today),
            overdue_task,
            Task(patient_id=petrov, title="Позвонить позже", due_date=today),
            Task(patient_id=sidorov, title="Выполнено", due_date=overdue - timedelta(days=5), done=True),
        ])
        session.commit()

    params = {"sort": "deadline"}
    page = client.get("/api/queue", params=params | {"limit": 1}).json()
    assert page["total"] == 3 and page["ready_total"] == 1 and page["restricted_total"] == 1
    [item] = page["items"]
    assert item["patient_id"] == petrov and item["task_due_date"] == overdue.isoformat() and item["overdue"] is True
    assert item["last_visit"] == "2026-08-01"
    queue = client.get("/api/queue", params=params | {"offset": 1}).json()
    assert [(item["patient_id"], item["task_due_date"], item["overdue"]) for item in queue["items"]] == [
        (ivanov, today.isoformat(), False), (sidorov, None, False),
    ]

    exported = client.get("/api/queue/export", params=params)
    rows = list(load_workbook(BytesIO(exported.content)).active.iter_rows(values_only=True))
    assert [row[0] for row in rows[1:]] == ["Петров Пациент", "Иванов Пациент", "Сидоров Пациент"]
    restricted = client.get("/api/queue/export", params=params | {"restricted": True})
    rows = list(load_workbook(BytesIO(restricted.content)).active.iter_rows(values_only=True))
    assert [row[0] for row in rows[1:]] == ["Петров Пациент"]

    # После закрытия самой ранней задачи Петров переместился бы за Иванова.
    assert client.patch(f"/api/tasks/{overdue_task.id}", json={"done": True}).status_code == 200
    following = client.get("/api/queue/next", params=params | {
        "after": petrov, "anchor_set": True, "after_due_date": overdue.isoformat(),
    }).json()
    assert following == {"patient_id": ivanov, "order_anchor": today.isoformat()}


def test_deadline_navigation_keeps_empty_anchor_after_task_created(client, three):
    ivanov, petrov, sidorov = three.values()
    today = clinic_today()
    assert client.post(f"/api/patients/{petrov}/tasks",
                       json={"title": "Позвонить", "due_date": today.isoformat()}).status_code == 201
    assert client.post(f"/api/patients/{ivanov}/tasks",
                       json={"title": "Позвонить", "due_date": (today - timedelta(days=1)).isoformat()}).status_code == 201
    following = client.get("/api/queue/next", params={
        "after": ivanov, "sort": "deadline", "anchor_set": True,
    }).json()
    assert following == {"patient_id": sidorov, "order_anchor": None}


def test_contact_order_uses_successful_records_and_keeps_original_position(client, three, session_factory):
    ivanov, petrov, sidorov = three.values()
    now = datetime.now(UTC).replace(tzinfo=None, microsecond=0)
    older, newer = now - timedelta(days=60), now - timedelta(days=40)
    with session_factory() as session:
        session.add_all([
            Communication(patient_id=ivanov, channel="manual", text="Отправлено", status="sent", created_at=older),
            Communication(patient_id=petrov, channel="max_link", text="Отправлено", status="sent", created_at=newer),
            Communication(patient_id=ivanov, channel="telegram_link", text="Не отправлено", status="failed", created_at=now),
        ])
        session.commit()

    params = {"sort": "last_contact"}
    items = client.get("/api/queue", params=params).json()["items"]
    assert [(item["patient_id"], item["last_contact_at"]) for item in items] == [
        (petrov, newer.isoformat()), (ivanov, older.isoformat()), (sidorov, None),
    ]
    assert items[0]["last_contact"] == {"date": newer.isoformat(), "channel": "max_link", "outcome": None}
    assert client.get("/api/queue/next", params=params | {"after": petrov}).json() == {
        "patient_id": ivanov, "order_anchor": older.isoformat(),
    }

    assert client.post(f"/api/patients/{ivanov}/communications", json={"text": "Повторный контакт"}).status_code == 201
    following = client.get("/api/queue/next", params=params | {
        "after": ivanov, "anchor_set": True, "after_last_contact_at": (older + timedelta(hours=3)).isoformat() + "+03:00",
    })
    assert following.json() == {"patient_id": sidorov, "order_anchor": None}
