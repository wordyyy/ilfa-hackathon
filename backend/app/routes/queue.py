from collections import Counter
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import Communication, Patient, Task, get_session
from ..profiles import compute_profiles
from ..segments import SEGMENTS, Profile

router = APIRouter()
RECENT_CONTACT_DAYS = 30


def _queue(session: Session) -> list[Profile]:
    cutoff = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=RECENT_CONTACT_DAYS)
    contacted = set(session.scalars(select(Communication.patient_id).where(
        Communication.status == "sent", Communication.created_at >= cutoff)))
    snoozed = set(session.scalars(select(Task.patient_id).where(Task.done.is_(False), Task.due_date > date.today())))
    skip = contacted | snoozed
    return [p for p in compute_profiles(session).values() if p.segment and p.patient_id not in skip]


@router.get("/api/segments")
def segments(session: Session = Depends(get_session)):
    queue = _queue(session)
    counts = Counter(p.segment for p in queue)
    ltv: dict[str, float] = {}
    for p in queue:
        ltv[p.segment] = ltv.get(p.segment, 0) + p.ltv
    return {
        "total": len(queue),
        "segments": [{"code": s.code, "title": s.title, "description": s.description, "count": counts[s.code],
                      "avg_ltv": round(ltv.get(s.code, 0) / counts[s.code], 2) if counts[s.code] else 0}
                     for s in SEGMENTS.values()],
    }


@router.get("/api/queue")
def queue(segment: str | None = None, limit: int = Query(50, le=200), offset: int = 0,
          session: Session = Depends(get_session)):
    items = _queue(session)
    if segment:
        items = [p for p in items if p.segment == segment]
    items.sort(key=lambda p: (-p.priority, p.patient_id))
    page = items[offset: offset + limit]
    patients = {p.id: p for p in session.scalars(select(Patient).where(Patient.id.in_([x.patient_id for x in page])))}
    return {
        "total": len(items),
        "items": [{
            "patient_id": x.patient_id,
            "last_name": patients[x.patient_id].last_name,
            "first_name": patients[x.patient_id].first_name,
            "sex": x.sex,
            "phone": patients[x.patient_id].phone,
            "marketing_consent": patients[x.patient_id].marketing_consent,
            "segment": x.segment,
            "segment_title": SEGMENTS[x.segment].title,
            "reason": x.triggers[0].reason,
            "other_segments": [t.code for t in x.triggers[1:]],
            "priority": round(x.priority, 1),
            "days_since_last": x.days_since_last,
            "ltv": round(x.ltv, 2),
            "visits": x.visits,
            "is_child": x.is_child,
        } for x in page],
    }
