"""История визитов из БД → профили пациентов с поводами для связи."""

from __future__ import annotations

from collections.abc import Collection
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import Patient, Visit, VisitItem
from .segments import History, ItemRec, Profile, VisitRec, build_profile


def as_of(session: Session) -> date:
    """«Сегодня» для расчёта давности — последняя дата в данных (демо на исторической выгрузке)."""
    return session.scalar(select(func.max(Visit.visit_date))) or date.today()


def vip_threshold(session: Session) -> float:
    """LTV, начиная с которого пациент входит в топ-10%."""
    totals = sorted(v for (v,) in session.execute(
        select(func.sum(VisitItem.amount)).join(Visit, Visit.id == VisitItem.visit_id).group_by(Visit.patient_id)))
    if not totals:
        return float("inf")
    return totals[min(len(totals) - 1, int(len(totals) * 0.9))]


def load_histories(session: Session, patient_ids: Collection[int] | None = None) -> list[History]:
    vq = select(Visit.id, Visit.patient_id, Visit.visit_date, Visit.comment, Visit.sex).order_by(Visit.visit_date, Visit.number)
    iq = select(VisitItem.visit_id, VisitItem.service, VisitItem.doctor, VisitItem.amount).order_by(VisitItem.id)
    if patient_ids is not None:
        vq = vq.where(Visit.patient_id.in_(patient_ids))
        iq = iq.join(Visit, Visit.id == VisitItem.visit_id).where(Visit.patient_id.in_(patient_ids))
    items: dict[int, list[ItemRec]] = {}
    for visit_id, service, doctor, amount in session.execute(iq):
        items.setdefault(visit_id, []).append(ItemRec(service, doctor, amount))
    sex = dict(session.execute(select(Patient.id, Patient.sex)).all())
    histories: dict[int, History] = {}
    for visit_id, patient_id, visit_date, comment, visit_sex in session.execute(vq):
        h = histories.setdefault(patient_id, History(patient_id, sex.get(patient_id), []))
        h.visits.append(VisitRec(visit_date, comment, items.get(visit_id, []), visit_sex))
    return list(histories.values())


def compute_profiles(session: Session, patient_ids: Collection[int] | None = None) -> dict[int, Profile]:
    today, vip = as_of(session), vip_threshold(session)
    return {h.patient_id: build_profile(h, today, vip) for h in load_histories(session, patient_ids)}
