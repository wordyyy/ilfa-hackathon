"""Рабочий день менеджера через API: от очереди до журнала, задачи, экономики, выгрузки и выхода."""

from app.clock import clinic_today

DOC = "Миловзорова Арина Романовна"


def test_manager_day(manager_client, add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)],
                    comment="Презентация плана лечения", sex="M")
    m = manager_client

    queue = m.get("/api/queue").json()
    assert queue["items"][0]["patient_id"] == pid and queue["items"][0]["segment"] == "unfinished"

    rec = m.get(f"/api/patients/{pid}/recommendations").json()["recommendations"][0]
    assert "Иван" in rec["text"]

    contact = m.patch(f"/api/patients/{pid}", json={"phone": "8 916 111 22 33", "marketing_consent": True})
    assert contact.json()["phone"] == "+79161112233"

    sent = m.post(f"/api/patients/{pid}/communications", json={
        "template_id": rec["template_id"], "segment": rec["segment"], "channel": "manual", "text": rec["text"]}).json()
    assert sent["status"] == "sent" and sent["user_name"] == "Менеджер Тестовый"
    assert m.get("/api/queue").json()["total"] == 0
    assert m.get("/api/communications").json()["stats"]["sent"] == 1

    task = m.post(f"/api/patients/{pid}/tasks", json={"title": "Уточнить, записался ли",
                                                     "due_date": clinic_today().isoformat()})
    assert task.status_code == 201 and m.get("/api/tasks/summary").json()["due"] == 1

    assert m.get("/api/economics").status_code == 200
    assert m.get("/api/queue/export").status_code == 200
    assert m.post("/api/templates", json={"title": "Т", "segment": "lapsed", "body": "Текст"}).status_code == 403

    m.post("/api/auth/logout")
    assert m.get("/api/queue").status_code == 401
