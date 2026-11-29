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
