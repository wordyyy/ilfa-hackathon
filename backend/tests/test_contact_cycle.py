"""Рабочий цикл менеджера: отметка без дублей, отмена, итог контакта, следующий пациент."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import update

from app import db
from app.clock import clinic_today

DOC = "Миловзорова Арина Романовна"


@pytest.fixture
def people(add_visit, client):
    """Три пациента с незавершённым лечением; LTV задаёт порядок в очереди: A > B > C."""
    add_visit("Свежий Сергей", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    ids = {}
    for name, amount in (("Альфа", 90000), ("Бета", 50000), ("Гамма", 10000)):
        ids[name] = add_visit(f"{name} Пациент", "2026-08-01", [("Лечение кариеса", DOC, amount)],
                              comment="Рекомендована профессиональная гигиена")
        client.patch(f"/api/patients/{ids[name]}", json={"phone": "+7 916 000 00 00", "marketing_consent": True})
    return ids


def send(c, pid, text="Здравствуйте!"):
    return c.post(f"/api/patients/{pid}/communications", json={"text": text})


def in_queue(client, pid):
    return pid in [i["patient_id"] for i in client.get("/api/queue").json()["items"]]


def test_same_send_twice_is_one_record(client, people):
    a = people["Альфа"]
    first, second = send(client, a), send(client, a)
    assert first.json()["id"] == second.json()["id"] and second.json()["duplicate"] is True
    assert send(client, a, "Другой текст").json()["id"] != first.json()["id"]
    assert len(client.get(f"/api/patients/{a}/communications").json()) == 2


def test_undo_own_send(client, manager_client, people, session_factory):
    a = people["Альфа"]
    cid = send(manager_client, a).json()["id"]
    assert not in_queue(client, a)
    assert manager_client.delete(f"/api/communications/{cid}").status_code == 204
    assert in_queue(client, a)

    cid = send(client, a).json()["id"]  # чужую отметку менеджер не отменяет
    assert manager_client.delete(f"/api/communications/{cid}").status_code == 403
    with session_factory() as s:
        s.execute(update(db.Communication).values(created_at=datetime.now(UTC).replace(tzinfo=None) - timedelta(minutes=20)))
        s.commit()
    assert client.delete(f"/api/communications/{cid}").status_code == 409


def test_no_answer_creates_callback_task(client, people):
    a = people["Альфа"]
    cid = send(client, a).json()["id"]
    r = client.put(f"/api/communications/{cid}/outcome", json={"outcome": "no_answer"})
    assert r.status_code == 200 and r.json()["outcome"] == "no_answer"
    tasks = client.get(f"/api/patients/{a}/tasks").json()
    assert tasks[0]["title"] == "Перезвонить: не дозвонились"
    assert tasks[0]["due_date"] == (clinic_today() + timedelta(days=1)).isoformat()


def test_callback_needs_date(client, people):
    cid = send(client, people["Альфа"]).json()["id"]
    assert client.put(f"/api/communications/{cid}/outcome", json={"outcome": "callback"}).status_code == 422
    assert client.put(f"/api/communications/{cid}/outcome", json={"outcome": "maybe"}).status_code == 422
    day = (clinic_today() + timedelta(days=5)).isoformat()
    assert client.put(f"/api/communications/{cid}/outcome", json={"outcome": "callback", "callback_date": day}).status_code == 200
    assert client.get(f"/api/patients/{people['Альфа']}/tasks").json()[0]["due_date"] == day


def age(session_factory, days):
    with session_factory() as s:
        past = datetime.now(UTC).replace(tzinfo=None) - timedelta(days=days)
        s.execute(update(db.Communication).values(created_at=past, outcome_at=past))
        s.commit()


def test_booked_keeps_patient_out_longer(client, people, session_factory):
    a, b = people["Альфа"], people["Бета"]
    ca, _ = send(client, a).json()["id"], send(client, b)
    client.put(f"/api/communications/{ca}/outcome", json={"outcome": "booked"})
    age(session_factory, 31)
    assert not in_queue(client, a) and in_queue(client, b)
    age(session_factory, 61)
    assert in_queue(client, a)


def test_declined_keeps_patient_out_half_a_year(client, people, session_factory):
    a = people["Альфа"]
    client.put(f"/api/communications/{send(client, a).json()['id']}/outcome", json={"outcome": "declined"})
    age(session_factory, 120)
    assert not in_queue(client, a)


def test_journal_counts_booked(client, people):
    cid = send(client, people["Альфа"]).json()["id"]
    client.put(f"/api/communications/{cid}/outcome", json={"outcome": "booked"})
    j = client.get("/api/communications").json()
    assert j["stats"]["booked"] == 1 and j["items"][0]["outcome"] == "booked"


def test_next_patient_follows_queue_order(client, people):
    a, b, c = people["Альфа"], people["Бета"], people["Гамма"]
    nxt = lambda pid, **kw: client.get("/api/queue/next", params={"after": pid, **kw}).json()["patient_id"]  # noqa: E731
    assert nxt(a) == b and nxt(b) == c and nxt(c) is None
    send(client, a)
    assert nxt(a) == b  # текущий уже вышел из очереди — всё равно следующий по порядку
    assert nxt(a, q="гамма") == c
    assert nxt(a, segment="unfinished") == b


def test_changing_outcome_replaces_auto_task(client, people):
    a = people["Альфа"]
    cid = send(client, a).json()["id"]
    client.put(f"/api/communications/{cid}/outcome", json={"outcome": "no_answer"})
    client.put(f"/api/communications/{cid}/outcome", json={"outcome": "no_answer"})
    assert len(client.get(f"/api/patients/{a}/tasks").json()) == 1
    client.put(f"/api/communications/{cid}/outcome", json={"outcome": "booked"})
    assert client.get(f"/api/patients/{a}/tasks").json() == []


def test_undo_removes_auto_task(client, people):
    a = people["Альфа"]
    cid = send(client, a).json()["id"]
    day = (clinic_today() + timedelta(days=7)).isoformat()
    client.put(f"/api/communications/{cid}/outcome", json={"outcome": "callback", "callback_date": day})
    assert client.delete(f"/api/communications/{cid}").status_code == 204
    assert client.get(f"/api/patients/{a}/tasks").json() == [] and in_queue(client, a)


def test_outcome_validation(client, people):
    cid = send(client, people["Альфа"]).json()["id"]
    past = (clinic_today() - timedelta(days=1)).isoformat()
    assert client.put(f"/api/communications/{cid}/outcome", json={"outcome": "callback", "callback_date": past}).status_code == 422
