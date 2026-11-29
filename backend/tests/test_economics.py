from app.economics import Assumptions, forecast

DOC = "Миловзорова Арина Романовна"


def test_economics_base(client, add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment="Презентация плана")
    add_visit("Иванов Иван", "2026-07-01")  # визит без оплаты не уменьшает средний чек
    e = client.get("/api/economics").json()
    seg = {s["code"]: s for s in e["segments"]}
    assert seg["unfinished"]["count"] == 1 and seg["unfinished"]["avg_check"] == 5000
    assert 0 < seg["unfinished"]["conversion"] < 1
    assert e["monthly_revenue"] == round((3000 + 5000 + 0) / 3, 2)  # три последних месяца: сен, авг, июль


def test_monthly_baseline_skips_partial_month(client, add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)])
    add_visit("Сидоров Сидор", "2026-07-01", [("Лечение кариеса", DOC, 1000)])
    add_visit("Петров Пётр", "2026-10-10", [("Лечение кариеса", DOC, 900)])  # октябрь ещё не закончился
    assert client.get("/api/economics").json()["monthly_revenue"] == 3000.0  # (3000 + 5000 + 1000) / 3



def test_forecast_matches_frontend_formula():
    base = {"monthly_revenue": 10000, "segments": [
        {"code": "a", "title": "A", "count": 10, "avg_check": 1000, "conversion": 0.3},
        {"code": "b", "title": "B", "count": 5, "avg_check": 2000, "conversion": 0.5},
        {"code": "c", "title": "C", "count": 0, "avg_check": 0, "conversion": 0.2},
    ]}
    f = forecast(base, Assumptions(minutes_per_contact=6, hourly_cost=100, fixed_cost=500, margin=0.5))
    assert [r["returned"] for r in f["rows"]] == [3, 3]  # 2.5 → 3, как Math.round во фронте
    assert f["patients"] == 15 and f["revenue"] == 9000
    assert f["cost"] == 650 and f["profit"] == 3850
    assert abs(f["roi"] - 3850 / 650) < 1e-9 and f["uplift"] == 0.9


def test_api_exposes_default_assumptions(client):
    a = client.get("/api/economics").json()["assumptions"]
    assert a == {"minutes_per_contact": 3, "hourly_cost": 400, "fixed_cost": 3000, "margin": 0.4}
