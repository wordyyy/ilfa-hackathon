"""Поиск пациента так, как его набирает менеджер."""

import pytest

DOC = "Миловзорова Арина Романовна"


@pytest.fixture
def people(add_visit, client):
    a = add_visit("Иванова Алёна", "2026-08-01", [("Лечение кариеса", DOC, 5000)])
    b = add_visit("Петров Пётр", "2026-08-02", [("Лечение кариеса", DOC, 3000)])
    assert client.patch(f"/api/patients/{a}", json={"phone": "+7 916 123-45-67"}).status_code == 200
    return a, b


@pytest.mark.parametrize("q", ["Иванова", "иванова", "ИВАНОВА", "иванова алена", "алёна иванова", "Иван",
                               "8 916 123-45-67", "+79161234567", "123-45-67", "+7 916 123", "8916123", "  иванова  "])
def test_finds(client, people, q):
    r = client.get("/api/patients", params={"q": q}).json()
    assert [p["id"] for p in r["items"]] == [people[0]]


@pytest.mark.parametrize("q", ["иванова пётр", "916 999", "сидоров", "ванова"])
def test_no_false_hits(client, people, q):
    assert client.get("/api/patients", params={"q": q}).json()["total"] == 0


def test_blank_query_lists_everyone(client, people):
    assert client.get("/api/patients", params={"q": "   "}).json()["total"] == 2


def test_number_words_match_whole_prefix(client, add_visit):
    a = add_visit("Фамилия_56 Имя_56", "2026-08-01")
    add_visit("Фамилия_1656 Имя_1656", "2026-08-02")
    r = client.get("/api/patients", params={"q": "фамилия_56"}).json()
    assert [p["id"] for p in r["items"]] == [a]


def test_short_query_with_many_matches(client, add_visit):
    for i in range(1200):  # больше старого лимита SQLite в 999 параметров
        add_visit(f"Анна{i} Аннова", "2026-08-01")
    assert client.get("/api/patients", params={"q": "а"}).json()["total"] == 1200
