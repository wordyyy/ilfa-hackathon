"""Фильтры очереди: поиск и «только с контактом», те же — в выгрузке Excel."""

from io import BytesIO

import pytest
from openpyxl import load_workbook

DOC = "Миловзорова Арина Романовна"


@pytest.fixture
def three(add_visit, client):
    add_visit("Свежий Сергей", "2026-09-30", [("Лечение кариеса", DOC, 3000)])  # задаёт дату среза, сам не в очереди
    ids = {name: add_visit(f"{name} Пациент", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment="Презентация плана")
           for name in ("Иванов", "Петров", "Сидоров")}
    client.patch(f"/api/patients/{ids['Иванов']}", json={"phone": "+7 916 111-11-11", "marketing_consent": True})
    client.patch(f"/api/patients/{ids['Петров']}", json={"phone": "+7 916 222-22-22"})
    return ids


def names(r):
    return sorted(i["last_name"] for i in r.json()["items"])


def test_ready_only_patients_with_phone_and_consent(client, three):
    everyone = client.get("/api/queue").json()
    assert everyone["total"] == 3 and everyone["ready_total"] == 1
    r = client.get("/api/queue", params={"ready": "true"})
    assert names(r) == ["Иванов"] and r.json()["total"] == 1


def test_search_in_queue(client, three):
    assert names(client.get("/api/queue", params={"q": "петров"})) == ["Петров"]
    assert names(client.get("/api/queue", params={"q": "8 916 222"})) == ["Петров"]
    assert client.get("/api/queue", params={"q": "петров", "ready": "true"}).json()["total"] == 0


def test_export_respects_filters(client, three):
    r = client.get("/api/queue/export", params={"q": "иванов", "ready": "true"})
    rows = list(load_workbook(BytesIO(r.content)).active.iter_rows(values_only=True))
    assert [row[0] for row in rows[1:]] == ["Иванов Пациент"]
