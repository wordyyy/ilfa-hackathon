from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import bindparam, func, select
from sqlalchemy.orm import Session, selectinload

from .. import messengers
from ..db import Patient, Visit, VisitItem, get_session
from ..profiles import as_of
from ..search import matching_ids

router = APIRouter()

def _patient_stats():
    """Подзапрос с агрегатами по пациенту: визиты, даты, выручка."""
    revenue = (select(Visit.patient_id, func.sum(VisitItem.amount).label("ltv"))
               .join(VisitItem, VisitItem.visit_id == Visit.id)
               .group_by(Visit.patient_id).subquery())
    visits = (select(Visit.patient_id,
                     func.count(Visit.id).label("visits"),
                     func.min(Visit.visit_date).label("first_visit"),
                     func.max(Visit.visit_date).label("last_visit"))
              .group_by(Visit.patient_id).subquery())
    return visits, revenue


SortKey = Literal["last_visit", "ltv", "visits", "name"]
Status = Literal["active", "cooling", "lost"]
# Статус по давности последнего визита — те же границы, что у цветной метки в списке
ACTIVE_DAYS, COOLING_DAYS = 60, 180


def _status_filter(status: Status, last_visit, today: date):
    active_from, cooling_from = today - timedelta(days=ACTIVE_DAYS), today - timedelta(days=COOLING_DAYS)
    if status == "active":
        return last_visit >= active_from
    if status == "cooling":
        return (last_visit < active_from) & (last_visit >= cooling_from)
    return last_visit < cooling_from


@router.get("/api/patients")
def list_patients(q: str | None = None, status: Status | None = None, sort: SortKey = "last_visit", desc: bool = True,
                  limit: int = Query(50, le=500), offset: int = 0,
                  session: Session = Depends(get_session)):
    today = as_of(session)
    visits, revenue = _patient_stats()
    ltv = func.coalesce(revenue.c.ltv, 0)
    stmt = (select(Patient, visits.c.visits, visits.c.first_visit, visits.c.last_visit, ltv.label("ltv"))
            .join(visits, visits.c.patient_id == Patient.id)
            .outerjoin(revenue, revenue.c.patient_id == Patient.id))
    if q and q.strip():
        # id подставляются в SQL литералами: на короткий запрос их тысячи, а старый SQLite ограничен 999 параметрами
        ids = bindparam("ids", matching_ids(session, q), expanding=True, literal_execute=True)
        stmt = stmt.where(Patient.id.in_(ids))
    # счётчики статусов — с учётом поиска, но без выбранного статуса: по ним видно, куда переключиться
    found = stmt.subquery()
    statuses = {s: session.scalar(select(func.count()).select_from(found).where(_status_filter(s, found.c.last_visit, today)))
                for s in ("active", "cooling", "lost")}
    if status:
        stmt = stmt.where(_status_filter(status, visits.c.last_visit, today))
    order = {"last_visit": visits.c.last_visit, "ltv": ltv, "visits": visits.c.visits,
             "name": Patient.last_name}[sort]
    total = session.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = session.execute(stmt.order_by(order.desc() if desc else order.asc())
                           .limit(limit).offset(offset)).all()
    return {
        "total": total,
        "as_of": today,
        "statuses": statuses,
        "items": [{
            "id": p.id, "last_name": p.last_name, "first_name": p.first_name, "sex": p.sex,
            "phone": p.phone, "visits": n, "first_visit": first, "last_visit": last,
            "days_since_last": (today - last).days, "ltv": round(value, 2),
        } for p, n, first, last, value in rows],
    }


@router.get("/api/patients/{patient_id}")
def get_patient(patient_id: int, session: Session = Depends(get_session)):
    p = session.scalar(select(Patient).where(Patient.id == patient_id)
                       .options(selectinload(Patient.visits).selectinload(Visit.items)))
    if p is None:
        raise HTTPException(404, "Пациент не найден")
    today = as_of(session)
    visits = [{
        "id": v.id, "number": v.number, "date": v.visit_date, "author": v.author,
        "comment": v.comment, "total": round(sum(i.amount for i in v.items), 2),
        "items": [{"service": i.service, "doctor": i.doctor, "qty": i.qty,
                   "price": i.price, "amount": i.amount} for i in v.items],
    } for v in p.visits]
    last = p.visits[-1].visit_date if p.visits else None
    doctors = sorted({i["doctor"] for v in visits for i in v["items"] if i["doctor"]})
    return {
        "id": p.id, "last_name": p.last_name, "first_name": p.first_name, "sex": p.sex,
        "phone": p.phone, "marketing_consent": p.marketing_consent, "note": p.note,
        "messengers": {"telegram": bool(p.telegram_chat_id), "max": bool(p.max_user_id)},
        "ltv": round(sum(v["total"] for v in visits), 2),
        "visits_count": len(visits),
        "first_visit": p.visits[0].visit_date if p.visits else None,
        "last_visit": last,
        "days_since_last": (today - last).days if last else None,
        "doctors": doctors,
        "visits": visits[::-1],  # новые сверху
    }


class PatientUpdate(BaseModel):
    phone: str | None = None
    marketing_consent: bool | None = None
    note: str | None = None


def normalize_phone(raw: str | None) -> str | None:
    if raw is None or not raw.strip():
        return None
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 11 and digits[0] in "78":
        digits = digits[1:]
    if len(digits) != 10:
        raise HTTPException(422, "Телефон: нужно 10 цифр после +7")
    return "+7" + digits


@router.patch("/api/patients/{patient_id}")
def update_patient(patient_id: int, body: PatientUpdate, session: Session = Depends(get_session)):
    p = session.get(Patient, patient_id)
    if p is None:
        raise HTTPException(404, "Пациент не найден")
    data = body.model_dump(exclude_unset=True)
    if "phone" in data:
        p.phone = normalize_phone(data["phone"])
    if data.get("marketing_consent") is not None:
        p.marketing_consent = data["marketing_consent"]
    if "note" in data:
        p.note = (data["note"] or "").strip() or None
    session.commit()
    return get_patient(patient_id, session)


@router.post("/api/patients/{patient_id}/messenger-invite")
def messenger_invite(patient_id: int, session: Session = Depends(get_session)):
    """Ссылки-приглашения к ботам клиники: пациент открывает и нажимает «Старт»."""
    p = session.get(Patient, patient_id)
    if p is None:
        raise HTTPException(404, "Пациент не найден")
    on = messengers.configured()
    if not (on["telegram"] or on["max"]):
        raise HTTPException(409, "Боты мессенджеров не настроены")
    if not on["invites"]:
        raise HTTPException(409, "Боты не принимают подключения: включите ILFA_MESSENGER_POLLING=1")
    try:
        links = messengers.invite_links(p)
    except messengers.MessengerError as e:
        raise HTTPException(502, str(e)) from e
    session.commit()
    expires = p.messenger_token_at + timedelta(days=messengers.INVITE_DAYS)
    return links | {"expires_at": expires}


@router.delete("/api/patients/{patient_id}/messengers/{bot}")
def messenger_unlink(patient_id: int, bot: Literal["telegram", "max"], session: Session = Depends(get_session)):
    """Отключить мессенджер: бот больше не пишет пациенту, пока тот снова не откроет приглашение."""
    p = session.get(Patient, patient_id)
    if p is None:
        raise HTTPException(404, "Пациент не найден")
    messengers.unlink_patient(p, bot)
    session.commit()
    return get_patient(patient_id, session)
