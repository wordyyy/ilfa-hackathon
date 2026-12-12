from datetime import timedelta

from app.clock import clinic_today

DOC = "Миловзорова Арина Романовна"
HYGIENE = "Рекомендована профессиональная гигиена"


def test_queue_row_shows_reason_service_and_last_contact(client, add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment=HYGIENE)
    [row] = client.get("/api/queue").json()["items"]
    assert row["patient_id"] == pid and row["event_date"] == "2026-08-01" and row["service"]
    assert row["last_contact"] is None

    client.patch(f"/api/patients/{pid}", json={"phone": "+7 916 000 00 00", "marketing_consent": True})
    sent = client.post(f"/api/patients/{pid}/communications", json={"channel": "whatsapp", "text": "Привет"}).json()
    cid = sent["id"]
    client.put(f"/api/communications/{cid}/outcome", json={"outcome": "no_answer"})
    # после контакта пациент выходит из очереди на 30 дней; последний контакт виден в задаче, поставленной итогом
    [task] = client.get(f"/api/patients/{pid}/tasks").json()
    details = {"outcome": "no_answer", "channel": "whatsapp"}
    assert task["source"] == {"date": sent["created_at"], **details}
    assert task["contact"] == {"id": cid, "created_at": sent["created_at"], **details}
    completed = client.patch(f"/api/tasks/{task['id']}", json={"done": True}).json()
    assert completed["source"] == task["source"] and completed["contact"] == task["contact"]


def test_manual_task_has_no_source(client, add_visit):
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment=HYGIENE)
    client.post(f"/api/patients/{pid}/tasks", json={"title": "Позвонить", "due_date": "2030-01-01"})
    [task] = client.get(f"/api/patients/{pid}/tasks").json()
    assert task["source"] is None and task["contact"] is None


def test_task_deadline_leaves_clinical_evidence_date_intact(client, add_visit):
    pid = add_visit("Пациент Тестовый", "2026-03-31", [("Установка имплантата", DOC, 20000)],
                    comment="Контроль через полгода")
    task_due = (clinic_today() - timedelta(days=1)).isoformat()
    assert client.post(f"/api/patients/{pid}/tasks", json={"title": "Позвонить", "due_date": task_due}).status_code == 201
    [row] = client.get("/api/queue", params={"sort": "deadline", "segment": "implant_control"}).json()["items"]
    assert row["patient_id"] == pid and row["event_date"] == "2026-03-31"
    assert row["due_date"] == "2026-09-30"
    assert row["task_due_date"] == task_due and row["overdue"] is True
