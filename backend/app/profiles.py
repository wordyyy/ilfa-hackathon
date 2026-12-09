"""История визитов из БД → профили пациентов с поводами для связи."""

from __future__ import annotations

import os
from collections.abc import Collection
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .clock import clinic_today
from .db import CommentSegmentation, Patient, ReviewResolution, Visit, VisitItem
from .history_evidence import assess_history
from .segments import (
    SEGMENTS,
    Evidence,
    History,
    ItemRec,
    Profile,
    Review,
    Trigger,
    VisitRec,
    build_profile,
    review_key,
)


def as_of(session: Session) -> date:
    """«Сегодня» для расчёта давности — последняя дата в данных (демо на исторической выгрузке)."""
    return session.scalar(select(func.max(Visit.visit_date))) or date.today()


def vip_threshold(session: Session, *, cutoff: date | None = None) -> float:
    """LTV, начиная с которого пациент входит в топ-10%."""
    query = select(func.sum(VisitItem.amount)).join(Visit, Visit.id == VisitItem.visit_id).group_by(Visit.patient_id)
    if cutoff is not None:
        query = query.where(Visit.visit_date <= cutoff)
    totals = sorted(session.scalars(query))
    if not totals:
        return float("inf")
    return totals[min(len(totals) - 1, int(len(totals) * 0.9))]


def load_histories(
    session: Session, patient_ids: Collection[int] | None = None, *, cutoff: date | None = None
) -> list[History]:
    vq = (
        select(Visit.id, Visit.patient_id, Visit.number, Visit.visit_date, Visit.comment, Visit.sex,
               Visit.identity_review, Patient.sex)
        .join(Patient, Patient.id == Visit.patient_id)
        .order_by(Visit.visit_date, Visit.number)
    )
    iq = (
        select(VisitItem.visit_id, VisitItem.service, VisitItem.doctor, VisitItem.qty, VisitItem.price, VisitItem.amount)
        .join(Visit, Visit.id == VisitItem.visit_id)
        .order_by(VisitItem.id)
    )
    if patient_ids is not None:
        vq = vq.where(Visit.patient_id.in_(patient_ids))
        iq = iq.where(Visit.patient_id.in_(patient_ids))
    if cutoff is not None:
        vq = vq.where(Visit.visit_date <= cutoff)
        iq = iq.where(Visit.visit_date <= cutoff)
    items: dict[int, list[ItemRec]] = {}
    for visit_id, service, doctor, qty, price, amount in session.execute(iq):
        items.setdefault(visit_id, []).append(ItemRec(service, doctor, amount, qty, price))
    histories: dict[int, History] = {}
    for visit_id, patient_id, number, visit_date, comment, visit_sex, identity_review, patient_sex in session.execute(vq):
        h = histories.setdefault(patient_id, History(patient_id, patient_sex, []))
        h.visits.append(VisitRec(visit_date, comment, items.get(visit_id, []), visit_sex, number, identity_review))
    if cutoff is not None:
        for history in histories.values():
            observed = {v.sex for v in history.visits if v.sex in ("M", "F")}
            history.sex = observed.pop() if len(observed) == 1 else None
    return list(histories.values())


def compute_profiles(session: Session, patient_ids: Collection[int] | None = None) -> dict[int, Profile]:
    today, vip = as_of(session), vip_threshold(session)
    return {h.patient_id: build_profile(h, today, vip) for h in load_histories(session, patient_ids)}


def recommendation_date() -> date:
    historical_cutoff = os.getenv("ILFA_RECOMMENDATION_AS_OF")
    return date.fromisoformat(historical_cutoff) if historical_cutoff else clinic_today()


def begin_read_snapshot(session: Session) -> None:
    connection = session.connection()
    if connection.dialect.name == "sqlite" and not connection.connection.driver_connection.in_transaction:
        # sqlite3 в режиме legacy не открывает транзакцию на SELECT.
        connection.exec_driver_sql("BEGIN")


def resolved_reviews(session: Session, patient_ids: Collection[int] | None = None) -> dict[int, set[str]]:
    """Отпечатки сверок, которые сотрудники отметили «Сверено», по пациентам."""
    q = select(ReviewResolution.patient_id, ReviewResolution.key)
    if patient_ids is not None:
        q = q.where(ReviewResolution.patient_id.in_(patient_ids))
    out: dict[int, set[str]] = {}
    for patient_id, key in session.execute(q):
        out.setdefault(patient_id, set()).add(key)
    return out


def _attach_comment_segments(
    session: Session, profiles: dict[int, Profile], cutoff: date, resolved: dict[int, set[str]],
) -> None:
    if not profiles:
        return
    q = (select(CommentSegmentation.patient_id, CommentSegmentation.segment, Visit.number, Visit.visit_date)
         .join(Visit, (Visit.number == CommentSegmentation.visit_number)
               & (Visit.patient_id == CommentSegmentation.patient_id))
         .where(CommentSegmentation.segment.is_not(None), CommentSegmentation.checked_through <= cutoff))
    # Для отдельной карточки достаточно прочитать один результат.
    if len(profiles) == 1:
        q = q.where(CommentSegmentation.patient_id == next(iter(profiles)))
    for patient_id, code, number, visit_date in session.execute(q):
        if patient_id not in profiles or code not in SEGMENTS:
            continue
        profile = profiles[patient_id]
        evidence = Evidence(number, visit_date)
        reason = "Дополнительный повод по комментарию к визиту. Сверьте исходную запись."
        profile.comment_trigger = Trigger(code, reason, (cutoff - visit_date).days, evidence, ("kev-4b",))
        review = Review(reason, evidence)
        if not profile.triggers and profile.review is None and review_key(review) not in resolved.get(patient_id, ()):
            profile.review = review


def compute_recommendation_profiles(
    session: Session, cutoff: date, patient_ids: Collection[int] | None = None,
) -> dict[int, Profile]:
    """Поводы и необходимость сверки из одного среза истории."""
    begin_read_snapshot(session)
    vip = vip_threshold(session, cutoff=cutoff)
    resolved = resolved_reviews(session, patient_ids)
    profiles = {}
    for history in load_histories(session, patient_ids, cutoff=cutoff):
        profile = build_profile(history, cutoff, vip, include_triggers=False)
        assess_history(history, profile, cutoff, resolved.get(history.patient_id, frozenset()))
        profiles[profile.patient_id] = profile
    _attach_comment_segments(session, profiles, cutoff, resolved)
    return profiles


def compute_recommendation_profile(session: Session, patient_id: int, cutoff: date) -> Profile | None:
    return compute_recommendation_profiles(session, cutoff, [patient_id]).get(patient_id)
