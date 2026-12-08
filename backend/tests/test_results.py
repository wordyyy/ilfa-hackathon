from datetime import timedelta

from app import db
from app.clock import clinic_today

DOC = "Миловзорова Арина Романовна"


def day(n: int) -> str:
    return (clinic_today() + timedelta(days=n)).isoformat()


def contact(client, pid, text="Здравствуйте!", segment="unfinished"):
    client.patch(f"/api/patients/{pid}", json={"phone": "+7 916 000 00 00", "marketing_consent": True})
    r = client.post(f"/api/patients/{pid}/communications", json={"channel": "manual", "text": text, "segment": segment})
    assert r.status_code == 201
    return r.json()["id"]


def test_empty_period(client):
    r = client.get("/api/results").json()
    assert r["totals"] == {"messages": 0, "contacted": 0, "booked": 0, "returned": 0, "revenue": 0,
                           "booked_rate": 0.0, "conversion": 0.0}
    assert r["by_segment"] == [] and r["by_manager"] == []


def test_funnel_booked_returned_and_revenue(client, add_visit):
    a = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)])
    b = add_visit("Петров Пётр", "2026-07-01", [("Гигиена", DOC, 3000)])
    ca = contact(client, a)
    client.put(f"/api/communications/{ca}/outcome", json={"outcome": "booked"})
    contact(client, b, segment="hygiene_due")
    contact(client, b, text="Напоминаем ещё раз", segment="hygiene_due")  # второе сообщение тому же пациенту
    add_visit("Петров Пётр", day(0), [("Осмотр", DOC, 999)])  # в день сообщения — ещё не возврат
    add_visit("Петров Пётр", day(1), [("Гигиена", DOC, 3500), ("Фторирование", DOC, 500)])

    r = client.get("/api/results").json()
    t = r["totals"]
    assert (t["messages"], t["contacted"], t["booked"], t["returned"], t["revenue"]) == (3, 2, 1, 1, 4000)
    assert t["booked_rate"] == 0.5 and t["conversion"] == 0.5
    assert r["outcomes"] == {"no_answer": 0, "callback": 0, "booked": 1, "declined": 0, "none": 2}
    seg = {s["code"]: s for s in r["by_segment"]}
    assert seg["unfinished"]["booked"] == 1 and seg["unfinished"]["returned"] == 0 and seg["unfinished"]["assumed"] == 0.30
    assert seg["hygiene_due"]["returned"] == 1 and seg["hygiene_due"]["revenue"] == 4000
    [m] = r["by_manager"]
    assert m["name"] == "Админ Тестовый" and m["messages"] == 3 and m["contacted"] == 2 and m["revenue"] == 4000
    assert r["visits_as_of"] == day(1)


def test_period_filter_and_managers(client, manager_client, add_visit, session_factory):
    old = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)])
    new = add_visit("Петров Пётр", "2026-07-01", [("Гигиена", DOC, 3000)])
    cid = contact(client, old)
    with session_factory() as s:
        s.get(db.Communication, cid).created_at -= timedelta(days=40)
        s.commit()
    contact(manager_client, new)
    assert client.get("/api/results").json()["totals"]["contacted"] == 2
    week = client.get("/api/results", params={"days": 7}).json()
    assert week["totals"]["contacted"] == 1 and [m["name"] for m in week["by_manager"]] == ["Менеджер Тестовый"]
    assert client.get("/api/results", params={"days": 30}).json()["totals"]["contacted"] == 1
    assert client.get("/api/results", params={"days": 3}).status_code == 422
    assert manager_client.get("/api/results").status_code == 200  # страница доступна и менеджеру


def test_results_need_login(client):
    from fastapi.testclient import TestClient

    from app.main import app
    assert TestClient(app).get("/api/results").status_code == 401


def test_follow_up_manager_is_listed(client, manager_client, add_visit):
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)])
    contact(client, pid)
    contact(manager_client, pid, text="Перезваниваю, как договорились")
    r = client.get("/api/results").json()
    rows = {m["name"]: m for m in r["by_manager"]}
    assert rows["Админ Тестовый"]["contacted"] == 1 and rows["Админ Тестовый"]["messages"] == 1
    assert rows["Менеджер Тестовый"]["contacted"] == 0 and rows["Менеджер Тестовый"]["messages"] == 1
    assert sum(m["messages"] for m in r["by_manager"]) == r["totals"]["messages"] == 2
