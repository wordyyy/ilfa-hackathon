from datetime import UTC, date, datetime, timedelta

import pytest

DOC = "Миловзорова Арина Романовна"


@pytest.fixture
def pid(add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    return add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)],
                     comment="Рекомендована профессиональная гигиена")


def day(n: int) -> str:
    return (date.today() + timedelta(days=n)).isoformat()


def test_future_task_snoozes_patient(client, pid):
    assert client.get("/api/queue").json()["total"] == 1
    r = client.post(f"/api/patients/{pid}/tasks", json={"title": "Перезвонить после отпуска", "due_date": day(10)})
    assert r.status_code == 201 and r.json()["author"] == "Админ Тестовый"
    assert client.get("/api/queue").json()["total"] == 0
    assert client.get("/api/tasks/summary").json()["due"] == 0


def test_overdue_task_listed_and_completed(client, pid):
    tid = client.post(f"/api/patients/{pid}/tasks", json={"title": "Позвонить", "due_date": day(-1)}).json()["id"]
    open_tasks = client.get("/api/tasks", params={"status": "open"}).json()
    assert open_tasks[0]["overdue"] is True and open_tasks[0]["patient_name"] == "Иванов Иван"
    assert client.get("/api/tasks/summary").json()["due"] == 1
    assert client.get("/api/queue").json()["total"] == 1  # просроченная задача контакт не откладывает
    assert client.patch(f"/api/tasks/{tid}", json={"done": True}).json()["done"] is True
    assert client.get("/api/tasks/summary").json()["due"] == 0
    assert [t["id"] for t in client.get("/api/tasks", params={"status": "done"}).json()] == [tid]
    assert len(client.get(f"/api/patients/{pid}/tasks").json()) == 1


def test_only_open_tasks_due_today_use_clinic_date(client, pid, monkeypatch):
    monkeypatch.setenv("ILFA_TZ", "Europe/Moscow")
    monkeypatch.setattr("app.clock._utcnow", lambda: datetime(2026, 9, 30, 22, tzinfo=UTC))
    task = client.post(f"/api/patients/{pid}/tasks", json={"title": "Позвонить", "due_date": "2026-10-01"}).json()
    assert task["due_today"] is True and task["overdue"] is False
    assert client.get("/api/tasks").json()[0]["due_today"] is True
    path = f"/api/tasks/{task['id']}"
    assert client.patch(path, json={"done": True}).json()["due_today"] is False
    assert client.get("/api/tasks", params={"status": "done"}).json()[0]["due_today"] is False
    assert client.patch(path, json={"done": False}).json()["due_today"] is True


def test_blank_title_rejected(client, pid):
    assert client.post(f"/api/patients/{pid}/tasks", json={"title": "  ", "due_date": day(1)}).status_code == 422


def test_repeated_submit_does_not_duplicate_task(client, pid):
    body = {"title": "Перезвонить пациенту", "due_date": day(1)}
    first = client.post(f"/api/patients/{pid}/tasks", json=body).json()
    again = client.post(f"/api/patients/{pid}/tasks", json=body).json()
    assert again["id"] == first["id"] and again["duplicate"] is True
    assert len(client.get(f"/api/patients/{pid}/tasks").json()) == 1
    # другой срок или текст — это уже новая задача
    other = client.post(f"/api/patients/{pid}/tasks", json=body | {"due_date": day(7)}).json()
    assert other["id"] != first["id"] and "duplicate" not in other


def test_simultaneous_submits_create_one_task(client, pid):
    from concurrent.futures import ThreadPoolExecutor
    body = {"title": "Перезвонить пациенту", "due_date": day(2)}
    with ThreadPoolExecutor(4) as pool:
        ids = list(pool.map(lambda _: client.post(f"/api/patients/{pid}/tasks", json=body).json()["id"], range(4)))
    assert len(set(ids)) == 1
    assert len(client.get(f"/api/patients/{pid}/tasks").json()) == 1
