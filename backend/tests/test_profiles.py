from datetime import date
from struct import pack

import pytest
from sqlalchemy import select

from app.db import Patient, Visit, VisitItem
from app.importer import import_files
from app.profiles import compute_recommendation_profile, load_histories

HYGIENE = ("Профессиональная гигиена", "Врач Гигиенист", 2, 2000, 3400)
CONSULT = ("Консультация", "Врач Терапевт", 1, 1500, 1500)
FLUORIDE = ("Фторирование", "Врач Гигиенист", 1, 800, 700)
IMPLANT = ("Установка имплантата", "Врач Хирург", 1, 21000, 20000)


def _record(kind, payload=b""):
    return pack("<HH", kind, len(payload)) + payload


def _xls(number, day, *, surname="Тестов", sex="", comment="", items=()):
    rows = [
        ("№", number),
        ("Дата визита", day),
        ("Фамилия", surname),
        ("Имя", "Тест"),
        ("Пол", sex),
        ("Комментарий", comment),
        ("Наименование", "Врач", "Количество", "Цена", "Сумма"),
        *items,
    ]
    # Минимальный лист Excel BIFF2 с кодировкой Windows-1251.
    records = [_record(0x0009, pack("<HH", 0x0000, 0x0010)), _record(0x0042, pack("<H", 1251))]
    for row, values in enumerate(rows):
        for column, value in enumerate(values):
            text = str(value).encode("cp1251")
            records.append(_record(0x0004, pack("<HH3xB", row, column, len(text)) + text))
    return f"Визит № {number}.xls", b"".join([*records, _record(0x000A)])


def _id(session, surname="Тестов"):
    return session.scalar(select(Patient.id).where(Patient.last_name == surname))


def test_one_visit_and_hygiene_only_are_independent_reasons(session_factory):
    with session_factory() as session:
        import_files(session, [_xls(10, "2026-01-01", items=(HYGIENE,))])
        patient_id = _id(session)
        at_boundary = compute_recommendation_profile(session, patient_id, date(2026, 3, 2))
        after_boundary = compute_recommendation_profile(session, patient_id, date(2026, 3, 3))

    assert not at_boundary.triggers
    assert [(trigger.code, trigger.evidence.visit_number) for trigger in after_boundary.triggers] == [
        ("hygiene_only", 10), ("one_time", 10),
    ]


def test_orthodontic_cadence_uses_its_own_last_visit_and_respects_removal(session_factory):
    ortho = ("Ортодонтическая коррекция", "Врач Ортодонт", 1, 2000, 2000)
    with session_factory() as session:
        import_files(session, [
            _xls(10, "2026-01-01", items=(ortho,)),
            _xls(11, "2026-01-31", items=(ortho,)),
            _xls(12, "2026-03-01", items=(CONSULT,)),
        ])
        patient_id = _id(session)
        recent = compute_recommendation_profile(session, patient_id, date(2026, 3, 20))
        overdue = compute_recommendation_profile(session, patient_id, date(2026, 3, 22))
        import_files(session, [_xls(13, "2026-03-23", comment="Снятие брекетов")])
        removed = compute_recommendation_profile(session, patient_id, date(2026, 4, 25))

    assert not recent.triggers
    assert overdue.triggers[0].code == "ortho_missed"
    assert overdue.triggers[0].evidence.visit_number == 11
    assert "ortho_missed" not in {t.code for t in removed.triggers}


def _get(client, patient_id, day):
    response = client.get(f"/api/patients/{patient_id}/recommendations", params={"as_of": day})
    assert response.status_code == 200
    return response.json()


def test_get_reads_only_patient_and_recalculates_after_xls_import(client, session_factory):
    with session_factory() as session:
        initial = import_files(session, [
            _xls(10, "2026-03-01", comment="Рекомендована профессиональная гигиена"),
            _xls(20, "2026-04-15", surname="Соседов", items=(HYGIENE,)),
        ])
        assert initial.created == 2 and initial.errors == []
        patient_id = _id(session)
    day = "2026-05-01"
    before = _get(client, patient_id, day)
    assert before["status"] == "ready"
    assert before["segments"][0]["code"] == "unfinished"
    assert before["segments"][0]["evidence"][0]["visit_number"] == "10"
    assert before["segments"][0]["evidence"][0]["visit_date"] == "2026-03-01"
    assert "в загруженной истории последующая услуга не найдена" in before["segments"][0]["reason"].lower()

    completed = _xls(11, "2026-04-10", items=(HYGIENE, CONSULT))
    with session_factory() as session:
        assert import_files(session, [completed]).created == 1
    after = _get(client, patient_id, day)
    assert after["status"] == "no_outreach"
    assert "unfinished" not in {segment["code"] for segment in after["segments"]}
    assert _get(client, patient_id, "2026-04-01")["segments"][0]["code"] == "unfinished"

    with session_factory() as session:
        assert import_files(session, [completed]).updated == 1
        history = load_histories(session, [patient_id], cutoff=date.fromisoformat(day))[0]
        assert history.visits[0].number == 10 and history.visits[0].items == []
        assert history.visits[1].comment is None and history.sex is None
        assert [
            (i.service, i.doctor, i.qty, i.price, i.amount) for i in history.visits[1].items
        ] == [HYGIENE, CONSULT]
        profile = compute_recommendation_profile(session, patient_id, date.fromisoformat(day))
        assert profile.visits == 2 and profile.ltv == HYGIENE[-1] + CONSULT[-1]

        assert import_files(session, [_xls(11, "2026-04-10", items=(FLUORIDE,))]).updated == 1
        profile = compute_recommendation_profile(session, patient_id, date.fromisoformat(day))
        assert profile.visits == 2 and profile.ltv == FLUORIDE[-1]
        assert [x.service for x in session.scalars(
            select(VisitItem).join(Visit).where(Visit.number == 11)
        )] == [FLUORIDE[0]]
    corrected = _get(client, patient_id, day)
    assert corrected["status"] == "needs_review"
    assert corrected["recommendations"] == []
    assert [(v["visit_number"], v["visit_date"]) for v in corrected["review_evidence"]] == [
        ("10", "2026-03-01"), ("11", "2026-04-10"),
    ]


def test_same_day_service_cannot_close_recommendation(client, session_factory):
    with session_factory() as session:
        import_files(session, [
            _xls(11, "2026-03-01", items=(HYGIENE,)),
            _xls(10, "2026-03-01", comment="Направить на гигиену"),
        ])
        patient_id = _id(session)
    review = _get(client, patient_id, "2026-05-01")
    assert review["status"] == "needs_review"
    assert [v["visit_number"] for v in review["review_evidence"]] == ["10", "11"]
    with session_factory() as session:
        import_files(session, [_xls(12, "2026-03-02", items=(HYGIENE,))])
    assert _get(client, patient_id, "2026-05-01")["status"] == "no_outreach"


@pytest.mark.parametrize("comment", [
    "Рекомендация гигиены отменена",
    "Профессиональная гигиена выполнена",
])
def test_later_explicit_comment_resolves_recommendation(session_factory, comment):
    with session_factory() as session:
        import_files(session, [
            _xls(10, "2026-03-01", comment="Рекомендована гигиена"),
            _xls(11, "2026-03-02", comment=comment),
        ])
        profile = compute_recommendation_profile(session, _id(session), date(2026, 6, 1))
    assert profile.review is None
    assert "unfinished" not in {trigger.code for trigger in profile.triggers}


@pytest.mark.parametrize("comment", [
    "Презентация плана лечения",
    "Рекомендована гигиена через 6–8 недель",
    "Рекомендована гигиена. Записан на 21.04.2026",
    "Рекомендована гигиена. Пациент отказался",
])
def test_uncertain_comment_goes_to_review(session_factory, comment):
    with session_factory() as session:
        import_files(session, [_xls(10, "2026-03-01", comment=comment)])
        profile = compute_recommendation_profile(session, _id(session), date(2026, 5, 1))
    assert profile.review.evidence.visit_number == 10
    assert "unfinished" not in {trigger.code for trigger in profile.triggers}


def test_untyped_plan_shows_relevant_later_visit_for_review(session_factory):
    temporary = ("Временная коронка", "Тестовый врач", 1, 1000, 1000)
    final = ("Фиксация постоянной коронки", "Тестовый врач", 1, 1000, 1000)
    with session_factory() as session:
        import_files(session, [
            _xls(10, "2026-03-01", items=(temporary,)),
            _xls(11, "2026-03-02", items=(CONSULT,)),
            _xls(12, "2026-03-03", items=(CONSULT,)),
            _xls(13, "2026-03-04", items=(CONSULT,)),
            _xls(14, "2026-04-01", items=(final,)),
            _xls(15, "2026-06-01", items=(final,)),
        ])
        profile = compute_recommendation_profile(session, _id(session), date(2026, 5, 1))

    assert profile.review is not None
    assert profile.review.evidence.visit_number == 10
    assert [visit.visit_number for visit in profile.review.evidence.related_visits] == [14]
    assert "unfinished" not in {trigger.code for trigger in profile.triggers}


def test_future_performance_is_not_confirmation(session_factory):
    with session_factory() as session:
        import_files(session, [_xls(10, "2026-03-01", comment="Обсудили план лечения. Рекомендована гигиена")])
        patient_id = _id(session)
        cutoff = date(2026, 5, 1)
        assert compute_recommendation_profile(session, patient_id, cutoff).segment == "unfinished"

        import_files(session, [_xls(11, "2026-04-30", comment="Гигиена будет выполнена")])
        profile = compute_recommendation_profile(session, patient_id, cutoff)
        assert profile.review.evidence.visit_number == 10
        assert profile.review.evidence.related_visits[0].visit_number == 11


def test_hygiene_denial_after_old_receipt_requires_review(client, session_factory):
    with session_factory() as session:
        import_files(session, [
            _xls(10, "2026-01-03", items=(HYGIENE,)),
            _xls(11, "2026-06-09", comment="Гигиена выполнена. Гигиена не требуется."),
            _xls(20, "2026-09-20", surname="Другой", items=(IMPLANT,)),
        ])
        patient_id = _id(session)
    card = client.get(f"/api/patients/{patient_id}/recommendations").json()
    assert card["status"] == "needs_review"
    assert card["recommendations"] == []
    assert [visit["visit_number"] for visit in card["review_evidence"]] == ["11", "10"]


def test_implant_due_is_based_on_comment_with_position_evidence(session_factory):
    with session_factory() as session:
        import_files(session, [_xls(10, "2026-03-31", items=(CONSULT, IMPLANT), comment="Контроль через полгода")])
        patient_id = _id(session)
        before = compute_recommendation_profile(session, patient_id, date(2026, 9, 29))
        assert all(t.code != "implant_control" for t in before.triggers)
        assert before.review is None
        current = compute_recommendation_profile(session, patient_id, date(2026, 9, 30))
        trigger = next(t for t in current.triggers if t.code == "implant_control")
        assert (trigger.evidence.visit_number, trigger.evidence.visit_date) == (10, date(2026, 3, 31))
        assert (trigger.evidence.service, trigger.evidence.doctor) == IMPLANT[:2]
        assert trigger.evidence.due_date == date(2026, 9, 30)

        import_files(session, [_xls(10, "2026-03-31", items=(CONSULT, IMPLANT))])
        uncertain = compute_recommendation_profile(session, patient_id, date(2026, 9, 30))
        assert uncertain.review.evidence.due_date is None
        assert uncertain.review.evidence.doctor == IMPLANT[1]


def test_cutoff_scopes_sex_and_vip_comparison(session_factory):
    with session_factory() as session:
        import_files(session, [
            _xls(10, "2026-03-01", items=(CONSULT,)),
            _xls(11, "2026-09-01", sex="муж"),
            _xls(20, "2026-09-01", surname="Соседов", items=(IMPLANT,)),
        ])
        patient_id = _id(session)
        past = compute_recommendation_profile(session, patient_id, date(2026, 8, 1))
        assert past.sex is None and past.is_vip
        current = compute_recommendation_profile(session, patient_id, date(2026, 9, 1))
        assert current.sex == "M" and not current.is_vip


def test_conflicting_sexes_and_disputed_name_change_require_review(session_factory):
    with session_factory() as session:
        import_files(session, [
            _xls(10, "2026-03-01", sex="жен", comment="Рекомендована гигиена"),
            _xls(11, "2026-05-01", sex="муж"),
            _xls(20, "2026-06-01", surname="Второй"),
        ])
        patient_id = _id(session)
        cutoff = date(2026, 7, 1)
        conflict = compute_recommendation_profile(session, patient_id, cutoff)
        assert conflict.sex is None
        assert conflict.review.evidence.visit_number == 10
        assert conflict.review.evidence.related_visits[0].visit_number == 11
        assert compute_recommendation_profile(session, patient_id, date(2026, 4, 1)).review is None

        dispute = import_files(session, [_xls(10, "2026-03-02", surname="Второй", items=(HYGIENE,))])
        assert dispute.created == dispute.updated == 0
        assert dispute.errors and "требует сверки" in dispute.errors[0]["error"]
        row = session.scalar(select(Visit).where(Visit.number == 10))
        assert row.patient_id == patient_id and row.visit_date == date(2026, 3, 1) and row.items == []
        identity = compute_recommendation_profile(session, patient_id, cutoff)
        assert "повторном импорте" in identity.review.reason
        assert identity.review.evidence.visit_number == 10


def test_zero_quantity_does_not_prove_performance(session_factory):
    with session_factory() as session:
        import_files(session, [
            _xls(10, "2026-03-01", comment="Рекомендована гигиена"),
            _xls(11, "2026-03-15", items=(("Профессиональная гигиена", HYGIENE[1], 0, 1000, 0),)),
        ])
        patient_id = _id(session)
        profile = compute_recommendation_profile(session, patient_id, date(2026, 5, 1))
        assert profile.review.evidence.related_visits[0].visit_number == 11
        history = load_histories(session, [patient_id])[0]
        assert history.visits[1].items[0].qty == 0


@pytest.mark.parametrize(("service", "unfinished", "needs_review"), [
    ("Фиксация постоянной коронки 26", False, False),
    ("Фиксация постоянной коронки 36", True, False),
    ("Фиксация постоянной коронки", False, True),
    ("Фиксация постоянной коронки 26 руб.", False, True),
    ("Фиксация постоянной коронки 26.04.2026", False, True),
    ("Фиксация постоянной коронки 26,00", False, True),
    ("Фиксация постоянной коронки 26 апреля", False, True),
    ("Фиксация постоянной коронки 26, 36", False, True),
    ("Фиксация постоянной коронки 26 / 36", False, True),
])
def test_completion_matches_crown_and_tooth(client, session_factory, service, unfinished, needs_review):
    with session_factory() as session:
        import_files(session, [
            _xls(10, "2026-03-01", comment="Рекомендована фиксация постоянной коронки 26"),
            _xls(11, "2026-04-10", items=((service, "Врач Ортопед", 1, 500, 500),)),
        ])
        patient_id = _id(session)
    result = _get(client, patient_id, "2026-05-01")
    assert ("unfinished" in {segment["code"] for segment in result["segments"]}) == unfinished
    assert (result["status"] == "needs_review") == needs_review


@pytest.mark.parametrize("service", ["Гигиенический инструктаж", "Возврат за профессиональную гигиену"])
def test_nonprocedural_receipt_preserves_hygiene_review_and_last_performance(client, session_factory, service):
    with session_factory() as session:
        import_files(session, [
            _xls(9, "2025-10-01", items=(HYGIENE,)),
            _xls(10, "2026-04-01", comment="Рекомендована гигиена"),
            _xls(11, "2026-05-10", items=((service, HYGIENE[1], 1, 500, 500),)),
        ])
        patient_id = _id(session)
    result = _get(client, patient_id, "2026-06-01")
    assert result["status"] == "needs_review"
    assert [visit["visit_number"] for visit in result["review_evidence"]] == ["10", "11"]
    hygiene = next(segment for segment in result["segments"] if segment["code"] == "hygiene_due")
    assert hygiene["evidence"][0]["visit_number"] == "9"
