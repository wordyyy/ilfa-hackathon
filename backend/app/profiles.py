"""История визитов из БД → профили пациентов с поводами для связи."""

from __future__ import annotations

from collections.abc import Collection
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import Patient, Visit, VisitItem
from .history_evidence import assess_history
from .segments import History, ItemRec, Profile, VisitRec, build_profile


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


def compute_recommendation_profile(session: Session, patient_id: int, cutoff: date) -> Profile | None:
    """История карточки и порог сравнения на единую дату расчёта."""
    histories = load_histories(session, [patient_id], cutoff=cutoff)
    if not histories:
        return None
    history = histories[0]
    profile = build_profile(history, cutoff, vip_threshold(session, cutoff=cutoff), include_triggers=False)
    assess_history(history, profile, cutoff)
    return profile
