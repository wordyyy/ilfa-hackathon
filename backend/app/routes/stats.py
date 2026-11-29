from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import Patient, Visit, VisitItem, get_session
from ..profiles import as_of

router = APIRouter()


@router.get("/api/stats/summary")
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
