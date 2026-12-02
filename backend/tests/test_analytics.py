"""Аналитика пациентов на маленькой понятной выборке."""

from datetime import date

import pytest

from app.analytics import build_analytics, rfm_code
from app.segments import History, ItemRec, VisitRec

AS_OF = date(2026, 9, 30)
DOC = "Миловзорова Арина Романовна"


def visit(day, service=None, amount=0.0):
    items = [ItemRec(service, DOC, amount)] if service else []
    return VisitRec(date.fromisoformat(day), None, items)


@pytest.fixture
def report():
    histories = [
        History(9, None, [visit("2025-09-15")]),  # первый месяц выгрузок: в «первом визите» не участвует
        History(1, "F", [visit("2025-10-05", "Профессиональная гигиена", 3000),
                         visit("2025-11-10", "Лечение кариеса", 5000), visit("2026-01-15", "Лечение кариеса", 7000)]),
        History(2, "M", [visit("2025-10-20", "Лечение кариеса", 10000)]),
        History(3, "F", [visit("2026-05-01", "Брекет-система", 20000), visit("2026-05-11", "Коррекция брекет-системы", 0)]),
        History(4, None, [visit("2026-09-10")]),  # пришёл недавно — судить о возврате рано
    ]
    return build_analytics(histories, AS_OF)


def test_kpi(report):
    k = report["kpi"]
    assert k["patients"] == 5 and k["repeat_share"] == 0.4 and k["one_visit_share"] == 0.6
    assert k["repeat_revenue_share"] == round(12000 / 45000, 4)  # выручка не первых визитов
    assert k["median_days_to_second"] == 23  # 36 и 10 дней
    assert k["returned_90_judged"] == 3 and k["returned_90"] == round(2 / 3, 4)  # пациенты 4 и 9 не судятся
    assert k["returned_paid_90"] == round(1 / 3, 4)  # у пациента 3 повторный визит бесплатный


def test_cohorts(report):
    rows = {r["month"]: r for r in report["cohorts"]}
    october = rows["2025-10"]
    assert october["patients"] == 2 and october["retention"] == [0.5, 0, 0.5, 0, 0, 0]
    assert rows["2026-05"]["retention"][:4] == [0, 0, 0, 0]  # второй визит в том же месяце — не возврат
    assert rows["2026-09"]["retention"] == [None] * 6  # месяцы после даты среза не считаются
    assert rows["2025-09"]["patients"] == 1 and report["start_month"] == "2025-09"


def test_rfm(report):
    by_code = {r["code"]: r for r in report["rfm"]}
    assert by_code["casual"]["patients"] == 2 and by_code["episodic"]["patients"] == 2 and by_code["new"]["patients"] == 1
    assert by_code["casual"]["revenue"] == 10000 and by_code["episodic"]["avg_ltv"] == 17500
    assert by_code["lost"]["patients"] == 0 and "скидк" in by_code["loyal"]["offer"]
    assert sum(r["patients"] for r in report["rfm"]) == 5
    assert by_code["loyal"]["share"] == 0 and by_code["loyal"]["avg_ltv"] == 0


@pytest.mark.parametrize("days, visits, code", [
    (10, 7, "loyal"), (90, 3, "growing"), (30, 1, "new"), (91, 5, "cooling"), (180, 1, "casual"),
    (181, 5, "lost"), (400, 2, "episodic"), (120, 3, "episodic"), (400, 1, "casual"), (91, 1, "casual"),
])
def test_rfm_thresholds(days, visits, code):
    assert rfm_code(days, visits) == code


def test_entry_and_weekdays(report):
    entry = {r["category"]: r for r in report["entry"]}
    assert entry["hygiene"]["returned"] == 1 and entry["therapy"]["returned"] == 0 and entry["ortho"]["returned"] == 1
    assert entry["diagnostics"]["returned"] is None and entry["diagnostics"]["judged"] == 0
    assert entry["hygiene"]["title"] == "Гигиена" and entry["ortho"]["avg_ltv"] == 20000
    assert entry["diagnostics"]["patients"] == 1  # пациент 9 из первого месяца выгрузок не входит
    days = report["weekdays"]
    assert [d["weekday"] for d in days][0] == "Пн" and len(days) == 7
    assert sum(d["visits"] for d in days) == 8


def test_empty():
    r = build_analytics([], AS_OF)
    assert r["kpi"]["repeat_share"] is None and r["cohorts"] == [] and r["first_date"] is None


def test_api(manager_client, anon, add_visit):
    add_visit("Петров Пётр", "2026-07-01", [("Осмотр", DOC, 0)])  # первый месяц выгрузок
    add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)])
    assert anon.get("/api/analytics").status_code == 401
    r = manager_client.get("/api/analytics").json()
    assert r["kpi"]["patients"] == 2 and [e["title"] for e in r["entry"]] == ["Лечение зубов"]


def test_unfinished_last_month_not_in_cohorts():
    h = [History(1, None, [visit("2026-08-20", "Лечение кариеса", 5000), visit("2026-09-05", "Лечение кариеса", 5000)])]
    closed = build_analytics(h, date(2026, 9, 30))["cohorts"][0]["retention"]
    open_month = build_analytics(h, date(2026, 9, 10))["cohorts"][0]["retention"]
    assert closed[0] == 1 and open_month[0] is None  # сентябрь ещё идёт — не судим
