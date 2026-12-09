"""«Сверено»: сотрудник снимает сверку, пациент возвращается в работу по остальной истории."""

import pytest
from sqlalchemy import select

from app.db import ReviewResolution, Visit

DOC = "Миловзорова Арина Романовна"


@pytest.fixture
def mixed(add_visit):
    """Разный пол в визитах — сверка принадлежности истории; без неё у пациента есть обычные поводы."""
    add_visit("Смирнова Анна", "2026-01-10", [("Лечение кариеса", DOC, 4000)], sex="F")
    return add_visit("Смирнова Анна", "2026-02-01", [("Лечение кариеса", DOC, 6000)], sex="M")


def card(client, pid):
    return client.get(f"/api/patients/{pid}/recommendations").json()


def resolve(client, pid, key):
    return client.post(f"/api/patients/{pid}/review/resolve", json={"key": key})


def test_resolve_identity_review_returns_patient_to_work(client, mixed):
    before = card(client, mixed)
    assert before["status"] == "needs_review" and before["review_key"] and before["last_resolution"] is None
    assert client.get("/api/queue").json()["items"][0]["segment"] == "needs_review"

    assert resolve(client, mixed, before["review_key"]).status_code == 200
    after = card(client, mixed)
    assert after["status"] == "ready" and after["primary_segment"] in {"vip_cooling", "lapsed"}
    assert after["review_key"] is None
    assert after["last_resolution"]["user_name"] == "Админ Тестовый"
    assert after["last_resolution"]["reason"] == before["review_reason"]
    [row] = client.get("/api/queue").json()["items"]
    assert row["patient_id"] == mixed and row["segment"] == after["primary_segment"]


def test_manager_can_resolve(manager_client, mixed):
    key = card(manager_client, mixed)["review_key"]
    assert resolve(manager_client, mixed, key).status_code == 200
    assert card(manager_client, mixed)["last_resolution"]["user_name"] == "Менеджер Тестовый"


def test_stale_or_unknown_key_is_rejected(client, mixed, session_factory):
    key = card(client, mixed)["review_key"]
    assert resolve(client, mixed, "0" * 32).status_code == 409
    assert resolve(client, mixed, key).status_code == 200
    assert resolve(client, mixed, key).status_code == 409  # сверки уже нет — снимать нечего
    with session_factory() as s:
        assert len(s.scalars(select(ReviewResolution)).all()) == 1
    assert client.post("/api/patients/999999/review/resolve", json={"key": key}).status_code == 404


def test_new_review_on_other_visit_needs_check_again(client, mixed, session_factory):
    resolve(client, mixed, card(client, mixed)["review_key"])
    with session_factory() as s:
        visit = s.scalar(select(Visit).where(Visit.patient_id == mixed).order_by(Visit.visit_date))
        visit.identity_review = "patient_name_changed"  # повторный импорт привёз другие ФИО в этом визите
        s.commit()
    again = card(client, mixed)
    assert again["status"] == "needs_review" and "повторном импорте" in again["review_reason"]
    assert resolve(client, mixed, again["review_key"]).status_code == 200
    assert card(client, mixed)["status"] == "ready"


def test_resolved_recommendation_review_leaves_queue_when_no_other_reason(client, add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment="Презентация плана лечения")
    before = card(client, pid)
    assert before["status"] == "needs_review"
    assert resolve(client, pid, before["review_key"]).status_code == 200
    assert card(client, pid)["status"] == "no_outreach"
    assert client.get("/api/queue").json()["total"] == 0


def test_resolving_newer_plan_keeps_older_unfinished_treatment(client, add_visit):
    """Снятая сверка рекомендации не прячет более ранний подтверждённый незавершённый план."""
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    add_visit("Иванов Иван", "2026-03-01", [("Лечение кариеса", DOC, 5000)],
              comment="Рекомендована профессиональная гигиена")
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment="Презентация плана лечения")
    before = card(client, pid)
    assert before["status"] == "needs_review"
    assert resolve(client, pid, before["review_key"]).status_code == 200
    after = card(client, pid)
    assert after["primary_segment"] == "unfinished"
    assert after["segments"][0]["evidence"][0]["visit_date"] == "2026-03-01"


def test_new_visit_does_not_bring_back_resolved_sex_review(client, mixed, add_visit):
    resolve(client, mixed, card(client, mixed)["review_key"])
    add_visit("Смирнова Анна", "2026-02-15", [("Лечение кариеса", DOC, 2000)], sex="M")
    add_visit("Смирнова Анна", "2026-02-20", [("Лечение кариеса", DOC, 2000)], sex="F")
    assert card(client, mixed)["status"] != "needs_review"


def test_resolve_requeues_comment_analysis(client, mixed, session_factory):
    from datetime import date, datetime

    from app.db import CommentSegmentation
    with session_factory() as s:
        s.add(CommentSegmentation(patient_id=mixed, revision="old", next_attempt_at=datetime(2026, 1, 1),
                                  checked_through=date(2026, 9, 30)))
        s.commit()
    resolve(client, mixed, card(client, mixed)["review_key"])
    with session_factory() as s:
        job = s.get(CommentSegmentation, mixed)
        assert job.revision != "old" and job.checked_through is None and job.segment is None
