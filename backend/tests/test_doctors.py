"""Сравнение врачей и связки услуг — на маленькой понятной выборке (срез 30.09.2026)."""

from datetime import date

import pytest

from app.doctors import build_doctor_stats
from app.segments import History, ItemRec, VisitRec
from app.service_groups import groups_of, main_group
from app.service_links import build_links

AS_OF = date(2026, 9, 30)
A, B, ORTHO = "Абдуллаев Абдулла Магомедович", "Гадирова Айнур Захировна", "Королева Ирина Алексеевна"


def visit(day, *items, comment=None):
    return VisitRec(date.fromisoformat(day), comment, [ItemRec(service, doctor, amount) for service, doctor, amount in items])


@pytest.mark.parametrize("service, groups", [
    ('Профессиональная гигиена полости рта "сменный" прикус с 6 до 12 лет', ("hygiene",)),
    ("Герметизация фиссур постоянного зуба", ("prevention",)),
    ("Компьютерная томография (КТ) 2х челюстей", ("diagnostics",)),
    ("Диагностическое препарирование", ()),  # этап лечения, не диагностика
    ("Прием (осмотр, консультация) врача-стоматолога первичный", ("consultation",)),
    ("Прием (консультация, осмотр) врача-ортодонта кандидата медицинских наук", ("ortho_consult", "consultation")),
    ("Ортодонтическая коррекция (плановое посещение)", ("ortho_plan", "ortho")),
    ("Плановое посещение врача ортодонта(Османова Ф.И. кмн)", ("ortho_plan", "ortho")),
    ("Брекет-система на 1 зубной ряд (металлический набор)", ("ortho",)),
    ("Лечение глубоко кариеса под увеличением 3-я категория", ("caries",)),
    ("Перелечивание 4х канального зуба , 3-й этап", ("endo",)),
    ("Цельноциркониевая коронка на имплантат винтовой фиксации", ("implant",)),
    ("Снятие коронки (аппарата)", ("prosthetics",)),
    ("Удаление зуба сложное 2 категория", ("extraction",)),
    ("Установка имплантата", ("implant_install", "implant")),
    ("Установка ортодонтического миниимплантата", ("ortho",)),
    ("Кюретаж лунки", ("postop",)),
    ("Инфильтрационная анестезия", ()),
    ("КТ одного сегмента", ("diagnostics",)),
    ("Повторный КТ снимок", ("diagnostics",)),
    ("Уходовый продукт для брекетов", ("ortho",)),
    ("Гель: эффект отбеливания", ()),  # «кт» внутри слова — не компьютерная томография
])
def test_service_groups(service, groups):
    assert groups_of(service) == groups
    assert main_group(service) == (groups[-1] if groups else None)


@pytest.fixture
def stats():
    histories = [
        # вернулся к тому же врачу на кариес через 30 дней; гигиена у другого врача возвратом не считается
        History(1, None, [visit("2026-03-01", ("Лечение кариеса", A, 10000), ("Инфильтрационная анестезия", A, 500)),
                          visit("2026-03-31", ("Лечение кариеса", A, 6000)),
                          visit("2026-04-05", ("Профессиональная гигиена", B, 5000))]),
        History(2, None, [visit("2026-03-01", ("Лечение кариеса", A, 8000)),
                          visit("2026-07-01", ("Лечение кариеса", A, 8000))]),          # вернулся позже 90 дней
        History(3, None, [visit("2026-09-01", ("Лечение кариеса", A, 4000))]),          # окно ещё не закрылось
        # ортодонт: после первичной консультации возврат — любой визит к этому же врачу
        History(4, None, [visit("2026-02-01", ("Прием (консультация, осмотр) врача-ортодонта", ORTHO, 1500)),
                          visit("2026-02-20", ("Брекет-система на 1 зубной ряд", ORTHO, 90000))]),
        History(5, None, [visit("2026-02-01", ("Прием (консультация, осмотр) врача-ортодонта", ORTHO, 1500))]),
        History(6, None, [visit("2026-02-01", ("Консультация", None, 0))]),             # услуга без врача — никому
    ]
    return build_doctor_stats(histories, AS_OF)


def row(stats, doctor, group):
    return next(r for r in stats["rows"] if r["doctor"] == doctor and r["group"] == group)


def test_doctor_all_services(stats):
    r = row(stats, A, "all")
    assert (r["patients"], r["base"], r["returned"], r["rate"]) == (3, 2, 1, 0.5)
    assert r["avg_check"] == round((10500 + 6000 + 8000 + 8000 + 4000) / 5, 2)  # чек — сумма услуг врача за визит
    assert r["reliable"] is False  # база меньше 20 — в рейтинг не идёт
    assert row(stats, B, "all")["patients"] == 1 and {r["doctor"] for r in stats["rows"]} == {A, B, ORTHO}


def test_doctor_by_group(stats):
    caries = row(stats, A, "caries")
    assert (caries["patients"], caries["base"], caries["returned"]) == (3, 2, 1) and caries["avg_check"] == 7200
    consult = row(stats, ORTHO, "ortho_consult")
    assert (consult["patients"], consult["base"], consult["returned"], consult["rate"]) == (2, 2, 1, 0.5)
    assert row(stats, ORTHO, "consultation")["returned"] == 0  # обычная группа: нужен повтор той же услуги
    assert row(stats, ORTHO, "ortho")["patients"] == 1
    groups = {g["code"]: g for g in stats["groups"]}
    assert list(groups)[0] == "all" and groups["ortho_consult"]["parent"] == "consultation"
    assert groups["caries"]["best"] is None and groups["caries"]["rate"] is None  # сравнивать не с кем


def test_best_doctor_needs_enough_patients():
    def many(doctor, start_id, returned):
        return [History(start_id + i, None, [visit("2026-01-10", ("Лечение кариеса", doctor, 5000))]
                        + ([visit("2026-02-10", ("Лечение кариеса", doctor, 5000))] if i < returned else []))
                for i in range(20)]
    stats = build_doctor_stats(many(A, 0, 12) + many(B, 100, 5), AS_OF)
    caries = next(g for g in stats["groups"] if g["code"] == "caries")
    assert caries["best"] == A and caries["rated"] == 2 and caries["rate"] == round(17 / 40, 4)
    assert row(stats, A, "caries")["rate"] == 0.6 and row(stats, B, "caries")["reliable"] is True


def test_links():
    def consult(pid, day, *later, comment=None):
        return History(pid, None, [visit(day, ("Прием (осмотр, консультация) врача-стоматолога", A, 1000)), *later,
                                   ] if not comment else [visit(day, ("Прием (осмотр, консультация) врача-стоматолога", A, 1000), comment=comment)])
    histories = [consult(i, "2026-03-01", visit("2026-03-10", ("Компьютерная томография (КТ) 2х челюстей", A, 3000))) for i in range(30)]
    histories += [
        consult(100, "2026-03-01"),                                                      # не пришёл на диагностику — напомнить
        consult(101, "2026-03-01", comment="Санирован, лечение не требуется"),           # закрыто комментарием
        consult(102, "2026-09-20"),                                                      # был недавно — рано
        consult(103, "2026-03-01", visit("2026-08-01", ("Компьютерная томография (КТ) 2х челюстей", A, 3000))),  # позже 90 дней
    ]
    links = {x["code"]: x for x in build_links(histories, AS_OF)}
    link = links["consultation__diagnostics"]
    assert (link["base"], link["happened"], link["tracked"]) == (33, 30, True) and link["rate"] == round(30 / 33, 4)
    assert link["title"] == "Консультация → диагностика"
    assert link["candidates"] == [100]  # 101 закрыт, 102 рано, у 103 диагностика в истории уже есть
    assert "diagnostics__consultation" not in links  # обратной связки не было


def test_api_doctors_admin_only(client, manager_client, anon, add_visit):
    add_visit("Иванов Иван", "2026-03-01", [("Лечение кариеса", A, 5000)])
    add_visit("Иванов Иван", "2026-03-20", [("Лечение кариеса", A, 5000)])
    add_visit("Свежий Сергей", "2026-09-30", [("Консультация", B, 1000)])
    data = client.get("/api/doctors").json()
    assert data["as_of"] == "2026-09-30" and data["min_base"] == 20 and data["window"] == 90
    first = data["rows"][0]
    assert (first["doctor"], first["group"], first["patients"], first["returned"]) == (A, "all", 1, 1)
    assert manager_client.get("/api/doctors").status_code == 403
    assert anon.get("/api/doctors").status_code == 401


def test_link_segment_lists_patients_to_remind(client, add_visit):
    for i in range(30):
        add_visit(f"Пришедший{i} Пациент", "2026-03-01", [("Прием (осмотр, консультация) врача-стоматолога", A, 1000)])
        add_visit(f"Пришедший{i} Пациент", "2026-03-10", [("Компьютерная томография (КТ) 2х челюстей", A, 3000)])
    waiting = add_visit("Забывший Захар", "2026-03-01", [("Прием (осмотр, консультация) врача-стоматолога", A, 1000)])
    add_visit("Свежий Сергей", "2026-09-30", [("Лечение кариеса", B, 1000)])
    links = {x["code"]: x for x in client.get("/api/segments/catalog").json()["links"]}
    link = links["consultation__diagnostics"]
    assert (link["title"], link["base"], link["happened"], link["patients"]) == ("Консультация → диагностика", 31, 30, 1)
    r = client.get("/api/segments/link/consultation__diagnostics/patients").json()
    assert r["total"] == 1 and r["items"][0]["id"] == waiting and r["segment"]["title"] == "Консультация → диагностика"
    assert client.get("/api/segments/link/consultation__diagnostics/export").status_code == 200
    assert client.get("/api/segments/link/hygiene__caries/patients").status_code == 404  # такой связки в данных нет
