from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from .db import Patient, Visit, VisitItem, get_session, init_db
from .importer import import_files, iter_xls

app = FastAPI(title="Ильфа CRM", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"],
                   allow_methods=["*"], allow_headers=["*"])


@app.on_event("startup")
def _startup() -> None:
    init_db()


def as_of(session: Session) -> date:
    """Дата «сегодня» для расчёта давности: последняя дата в данных (для демо на выгрузке)."""
    return session.scalar(select(func.max(Visit.visit_date))) or date.today()


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/import")
async def upload(files: list[UploadFile], session: Session = Depends(get_session)):
    """Принимает .xls-карточки визитов и/или zip-архивы с ними."""
    payload = []
    for f in files:
        payload.extend(iter_xls(f.filename or "", await f.read()))
    if not payload:
        raise HTTPException(400, "Не найдено ни одного .xls-файла")
    return import_files(session, payload).__dict__


# --- Пациенты -------------------------------------------------------------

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


@app.get("/api/patients")
def list_patients(q: str | None = None, sort: SortKey = "last_visit", desc: bool = True,
                  limit: int = Query(50, le=500), offset: int = 0,
                  session: Session = Depends(get_session)):
    visits, revenue = _patient_stats()
    ltv = func.coalesce(revenue.c.ltv, 0)
    stmt = (select(Patient, visits.c.visits, visits.c.first_visit, visits.c.last_visit, ltv.label("ltv"))
            .join(visits, visits.c.patient_id == Patient.id)
            .outerjoin(revenue, revenue.c.patient_id == Patient.id))
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Patient.last_name.ilike(like), Patient.first_name.ilike(like),
                              Patient.phone.ilike(like)))
    order = {"last_visit": visits.c.last_visit, "ltv": ltv, "visits": visits.c.visits,
             "name": Patient.last_name}[sort]
    total = session.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = session.execute(stmt.order_by(order.desc() if desc else order.asc())
                           .limit(limit).offset(offset)).all()
    today = as_of(session)
    return {
        "total": total,
        "as_of": today,
        "items": [{
            "id": p.id, "last_name": p.last_name, "first_name": p.first_name, "sex": p.sex,
            "phone": p.phone, "visits": n, "first_visit": first, "last_visit": last,
            "days_since_last": (today - last).days, "ltv": round(value, 2),
        } for p, n, first, last, value in rows],
    }


@app.get("/api/patients/{patient_id}")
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
        "ltv": round(sum(v["total"] for v in visits), 2),
        "visits_count": len(visits),
        "first_visit": p.visits[0].visit_date if p.visits else None,
        "last_visit": last,
        "days_since_last": (today - last).days if last else None,
        "doctors": doctors,
        "visits": visits[::-1],  # новые сверху
    }


# --- Дашборд --------------------------------------------------------------

@app.get("/api/stats/summary")
def summary(session: Session = Depends(get_session)):
    month = func.strftime("%Y-%m", Visit.visit_date)
    by_month = session.execute(
        select(month, func.count(func.distinct(Visit.id)), func.coalesce(func.sum(VisitItem.amount), 0))
        .outerjoin(VisitItem, VisitItem.visit_id == Visit.id).group_by(month).order_by(month)).all()
    top_services = session.execute(
        select(VisitItem.service, func.count(), func.sum(VisitItem.amount))
        .group_by(VisitItem.service).order_by(func.sum(VisitItem.amount).desc()).limit(10)).all()
    doctors = session.execute(
        select(VisitItem.doctor, func.count(func.distinct(VisitItem.visit_id)), func.sum(VisitItem.amount))
        .where(VisitItem.doctor.is_not(None)).group_by(VisitItem.doctor)
        .order_by(func.sum(VisitItem.amount).desc())).all()
    return {
        "as_of": as_of(session),
        "patients": session.scalar(select(func.count(Patient.id))),
        "visits": session.scalar(select(func.count(Visit.id))),
        "revenue": round(session.scalar(select(func.coalesce(func.sum(VisitItem.amount), 0))), 2),
        "by_month": [{"month": m, "visits": v, "revenue": round(r, 2)} for m, v, r in by_month],
        "top_services": [{"service": s, "count": c, "revenue": round(r, 2)} for s, c, r in top_services],
        "doctors": [{"doctor": d, "visits": v, "revenue": round(r, 2)} for d, v, r in doctors],
    }
