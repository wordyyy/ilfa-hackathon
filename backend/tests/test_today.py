"""Экран «Сегодня»: задачи, кого можно взять в работу, итоги сотрудника за день."""

from datetime import timedelta

import pytest

from app.clock import clinic_today

DOC = "Миловзорова Арина Романовна"


@pytest.fixture
def two(add_visit, client):
    add_visit("Свежий Сергей", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    ids = [add_visit(f"{n} Пациент", "2026-08-01", [("Лечение кариеса", DOC, amt)],
                     comment="Рекомендована профессиональная гигиена")
           for n, amt in (("Альфа", 90000), ("Бета", 50000))]
    for pid in ids:
        client.patch(f"/api/patients/{pid}", json={"phone": "+7 916 000 00 00", "marketing_consent": True})
    return ids


def test_empty_day(client, add_visit):
    add_visit("Свежий Сергей", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    t = client.get("/api/today").json()
    assert (t["tasks_overdue"], t["tasks_today"], t["ready"], t["sent_today"], t["booked_today"], t["top"]) == (0, 0, 0, 0, 0, [])


def test_tasks_counted_by_clinic_date(client, two):
    a = two[0]
    for days in (-1, 0, 3):
        client.post(f"/api/patients/{a}/tasks", json={"title": "Позвонить", "due_date": (clinic_today() + timedelta(days=days)).isoformat()})
    done = client.post(f"/api/patients/{a}/tasks", json={"title": "Готово", "due_date": clinic_today().isoformat()}).json()
    client.patch(f"/api/tasks/{done['id']}", json={"done": True})
    t = client.get("/api/today").json()
    assert t["tasks_overdue"] == 1 and t["tasks_today"] == 1


def test_work_and_results_of_the_day(client, manager_client, two):
    a, b = two
    t = client.get("/api/today").json()
    assert t["ready"] == 2 and [p["patient_id"] for p in t["top"]] == [a, b]
    cid = client.post(f"/api/patients/{a}/communications", json={"text": "Здравствуйте"}).json()["id"]
    client.put(f"/api/communications/{cid}/outcome", json={"outcome": "booked"})
    manager_client.post(f"/api/patients/{b}/communications", json={"text": "Здравствуйте"})
    mine = client.get("/api/today").json()
    assert mine["ready"] == 0 and mine["sent_today"] == 1 and mine["booked_today"] == 1
    assert manager_client.get("/api/today").json()["sent_today"] == 1
