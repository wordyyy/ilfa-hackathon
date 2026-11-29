from datetime import date

from app.features import build_dataset

DOC = "Миловзорова Арина Романовна"
CARIES = "Лечение кариеса"


def test_dataset_has_no_future_leak(session_factory, add_visit):
    a = add_visit("Иванов Иван", "2026-01-10", [(CARIES, DOC, 5000)])
    add_visit("Иванов Иван", "2026-03-01", [(CARIES, DOC, 7000)])
    b = add_visit("Петров Пётр", "2026-01-15", [("Профессиональная гигиена полости рта", DOC, 9000)])
    add_visit("Сидоров Сидор", "2026-03-10", [(CARIES, DOC, 1000)])  # впервые пришёл после среза
    with session_factory() as s:
        rows = {r["patient_id"]: r for r in build_dataset(s, cutoff=date(2026, 2, 1), horizon=60)}
    assert set(rows) == {a, b}
    assert rows[a]["visits"] == 1 and rows[a]["ltv"] == 5000 and rows[a]["days_since_last"] == 22  # только прошлое
    assert rows[a]["returned_60d"] == 1 and rows[a]["days_to_next_visit"] == 28
    assert rows[b]["returned_60d"] == 0 and rows[b]["days_to_next_visit"] == "" and rows[b]["cat_hygiene"] == 1


def test_default_cutoff_leaves_room_for_labels(session_factory, add_visit):
    add_visit("Иванов Иван", "2026-09-30", [(CARIES, DOC, 5000)])
    p = add_visit("Петров Пётр", "2026-05-01", [(CARIES, DOC, 3000)])
    with session_factory() as s:
        rows = build_dataset(s)  # срез = последняя дата − 90 дней = 2026-07-02
    assert [r["patient_id"] for r in rows] == [p] and rows[0]["cutoff"] == "2026-07-02"
