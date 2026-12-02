"""Фильтр «Пациентов» по статусу — давности последнего визита (те же границы, что у цветной метки)."""

import pytest

DOC = "Миловзорова Арина Романовна"


@pytest.fixture
def people(add_visit):
    """Срез 30.09.2026: 60 дней назад — 01.08, 180 дней назад — 03.04."""
    return {
        "today": add_visit("Сегодня Сева", "2026-09-30", [("Консультация", DOC, 1000)]),
        "edge_active": add_visit("Граница Галя", "2026-08-01", [("Консультация", DOC, 1000)]),
        "cooling": add_visit("Остывший Олег", "2026-07-31", [("Консультация", DOC, 1000)]),
        "edge_cooling": add_visit("Полгода Поля", "2026-04-03", [("Консультация", DOC, 1000)]),
        "lost": add_visit("Давний Дима", "2026-04-02", [("Консультация", DOC, 1000)]),
    }


def names(r):
    return sorted(i["last_name"] for i in r.json()["items"])


def test_status_filter_and_counts(client, people):
    everyone = client.get("/api/patients").json()
    assert everyone["total"] == 5 and everyone["statuses"] == {"active": 2, "cooling": 2, "lost": 1}
    assert names(client.get("/api/patients", params={"status": "active"})) == ["Граница", "Сегодня"]
    assert names(client.get("/api/patients", params={"status": "cooling"})) == ["Остывший", "Полгода"]
    lost = client.get("/api/patients", params={"status": "lost"})
    assert names(lost) == ["Давний"] and lost.json()["total"] == 1
    assert lost.json()["statuses"] == {"active": 2, "cooling": 2, "lost": 1}  # счётчики не зависят от выбранного статуса
    assert all(60 < i["days_since_last"] <= 180 for i in client.get("/api/patients", params={"status": "cooling"}).json()["items"])


def test_status_counts_follow_search(client, people):
    r = client.get("/api/patients", params={"q": "олег", "status": "active"}).json()
    assert r["total"] == 0 and r["statuses"] == {"active": 0, "cooling": 1, "lost": 0}


def test_unknown_status_rejected(client, people):
    assert client.get("/api/patients", params={"status": "vip"}).status_code == 422
