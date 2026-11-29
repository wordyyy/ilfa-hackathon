from datetime import date

from app.segments import SEGMENTS, History, ItemRec, VisitRec, build_profile

AS_OF = date(2026, 9, 30)
NO_VIP = 10 ** 12


def hist(*visits, sex=None):
    """visits: (дата ISO, [(услуга, сумма)], комментарий)."""
    return History(1, sex, [
        VisitRec(date.fromisoformat(d), comment, [ItemRec(s, "Иванова Анна Сергеевна", a) for s, a in items])
        for d, items, comment in visits
    ])


def codes(h, vip=NO_VIP):
    return [t.code for t in build_profile(h, AS_OF, vip).triggers]


ORTHO = "Ортодонтическая коррекция (плановое посещение)"
HYGIENE = "Профессиональная гигиена полости рта и зубов 1-я категория сложности"


def test_recent_visit_has_no_triggers():
    assert codes(hist(("2026-09-20", [("Лечение кариеса", 5000)], None))) == []


def test_unfinished_by_comment():
    assert codes(hist(("2026-08-01", [], "Презентация плана лечения"))) == ["unfinished"]


def test_planned_visit_is_not_unfinished():
    assert "unfinished" not in codes(hist(("2026-08-01", [], "Плановый прием")))


def test_unfinished_by_temporary_filling():
    assert codes(hist(("2026-08-20", [("Временная пломба // Терапия", 800)], None))) == ["unfinished"]


def test_implant_control():
    p = build_profile(hist(
        ("2026-02-01", [("Установка имплантата", 22000)], None),
        ("2026-03-01", [("Приём (осмотр, консультация) врача-стоматолога повторный", 0)], None),
    ), AS_OF, NO_VIP)
    assert p.segment == "implant_control"
    assert "01.02.2026" in p.triggers[0].reason


def test_implant_with_hygiene_after_is_fine():
    assert "implant_control" not in codes(hist(
        ("2026-02-01", [("Установка имплантата", 22000)], None),
        ("2026-06-01", [(HYGIENE, 9000)], None),
    ))


def test_ortho_missed():
    visits = [(d, [(ORTHO, 7000)], None) for d in ("2026-03-01", "2026-04-01", "2026-05-01", "2026-06-01")]
    assert codes(hist(*visits))[0] == "ortho_missed"


def test_ortho_on_schedule():
    visits = [(d, [(ORTHO, 7000)], None) for d in ("2026-07-05", "2026-08-05", "2026-09-05")]
    assert "ortho_missed" not in codes(hist(*visits))


def test_ortho_finished():
    visits = [(d, [(ORTHO, 7000)], None) for d in ("2026-03-01", "2026-04-01", "2026-05-01")]
    visits.append(("2026-06-01", [], "снятие брекет системы"))
    assert "ortho_missed" not in codes(hist(*visits))


def test_vip_cooling():
    assert "vip_cooling" in codes(hist(("2026-05-01", [("Коронка из диоксид-циркония", 50000)], None)), vip=10000)


def test_kids_sorted_by_weight():
    h = hist(("2026-04-01", [("Лечение кариеса молочного зуба средней степени (с анест и кофер)", 8100)], None))
    assert codes(h) == ["kids_checkup", "one_time", "lapsed"]


def test_hygiene_only():
    assert codes(hist(
        ("2026-05-01", [(HYGIENE, 9000)], None),
        ("2026-05-15", [("Прием (осмотр, консультация) врача-стоматолога первичный", 1000)], None),
    )) == ["hygiene_only"]


def test_priority_adds_ltv_bonus():
    p = build_profile(hist(("2026-08-01", [("Лечение кариеса", 100_000)], "Презентация плана")), AS_OF, NO_VIP)
    assert p.priority == SEGMENTS["unfinished"].weight + 5


def test_implant_word_is_not_a_plan():
    h = hist(("2026-08-01", [], "конс. по имплантации/ раньше по вр. неудобно"),
             ("2026-08-02", [], "что-то с имплантом, планирует прийти"))
    assert "unfinished" not in codes(h)
