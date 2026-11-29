from collections import defaultdict
from statistics import mean

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import Visit, VisitItem, get_session
from ..profiles import as_of, compute_profiles
from ..segments import SEGMENTS

router = APIRouter()


@router.get("/api/economics")
def economics(session: Session = Depends(get_session)):
    """База для расчёта: размер сегментов, средний чек пациентов сегмента, допущения по конверсии."""
    by_segment = defaultdict(list)
    for p in compute_profiles(session).values():
        if p.segment:
            by_segment[p.segment].append(p)

    def avg_check(code: str) -> float:
        checks = [p.ltv / p.paid_visits for p in by_segment[code] if p.paid_visits]
        return round(mean(checks), 2) if checks else 0.0

    month = func.strftime("%Y-%m", Visit.visit_date)
    last_months = session.execute(
        select(month, func.coalesce(func.sum(VisitItem.amount), 0))
        .outerjoin(VisitItem, VisitItem.visit_id == Visit.id)
        .group_by(month).order_by(month.desc()).limit(3)).all()
    return {
        "as_of": as_of(session),
        "monthly_revenue": round(mean(r for _, r in last_months), 2) if last_months else 0,
        "segments": [{"code": s.code, "title": s.title, "count": len(by_segment[s.code]),
                      "avg_check": avg_check(s.code), "conversion": s.conversion} for s in SEGMENTS.values()],
    }
