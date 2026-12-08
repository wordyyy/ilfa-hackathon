DOC = "Миловзорова Арина Романовна"
HYGIENE = "Рекомендована профессиональная гигиена"


def test_queue_row_shows_reason_service_and_last_contact(client, add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment=HYGIENE)
    [row] = client.get("/api/queue").json()["items"]
    assert row["patient_id"] == pid and row["event_date"] == "2026-08-01" and row["service"]
    assert row["last_contact"] is None

    client.patch(f"/api/patients/{pid}", json={"phone": "+7 916 000 00 00", "marketing_consent": True})
    cid = client.post(f"/api/patients/{pid}/communications", json={"channel": "whatsapp", "text": "Привет"}).json()["id"]
    client.put(f"/api/communications/{cid}/outcome", json={"outcome": "no_answer"})
    # после контакта пациент выходит из очереди на 30 дней; последний контакт виден в задаче, поставленной итогом
    [task] = client.get(f"/api/patients/{pid}/tasks").json()
    assert task["source"]["outcome"] == "no_answer" and task["source"]["channel"] == "whatsapp"


def test_manual_task_has_no_source(client, add_visit):
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment=HYGIENE)
    client.post(f"/api/patients/{pid}/tasks", json={"title": "Позвонить", "due_date": "2030-01-01"})
    assert client.get(f"/api/patients/{pid}/tasks").json()[0]["source"] is None
