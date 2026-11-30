"""Экран «Сегодня»: рабочий день менеджера одним запросом."""

import os
from datetime import datetime, time, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import current_user
from ..clock import clinic_today
from ..db import Communication, Patient, Task, User, get_session
from ..segments import SEGMENTS
from .queue import _reachable_ids, _filtered_queue

router = APIRouter()
TOP = 5


def _day_start_utc() -> datetime:
    """Начало сегодняшнего дня клиники в UTC — в базе время отметок хранится в UTC."""
    tz = ZoneInfo(os.environ.get("ILFA_TZ", "Europe/Moscow"))
    return datetime.combine(clinic_today(), time.min, tz).astimezone(timezone.utc).replace(tzinfo=None)


@router.get("/api/today")
def today(session: Session = Depends(get_session), user: User = Depends(current_user)):
    day = clinic_today()
    open_tasks = select(func.count(Task.id)).where(Task.done.is_(False))
    reachable = _reachable_ids(session)
    ready = [p for p in _filtered_queue(session, None, None) if p.patient_id in reachable]
    start = _day_start_utc()
    mine = select(func.count(Communication.id)).where(Communication.user_id == user.id, Communication.status == "sent")
    top = ready[:TOP]
    names = {p.id: p for p in session.scalars(select(Patient).where(Patient.id.in_([x.patient_id for x in top])))}
    return {
        "date": day,
        "tasks_overdue": session.scalar(open_tasks.where(Task.due_date < day)),
        "tasks_today": session.scalar(open_tasks.where(Task.due_date == day)),
        "ready": len(ready),
        "sent_today": session.scalar(mine.where(Communication.created_at >= start)),
        # «записался» засчитывается в день, когда итог поставлен, — даже если сообщение ушло вчера
        "booked_today": session.scalar(mine.where(Communication.outcome == "booked", Communication.outcome_at >= start)),
        "top": [{"patient_id": x.patient_id, "last_name": names[x.patient_id].last_name,
                 "first_name": names[x.patient_id].first_name, "segment_title": SEGMENTS[x.segment].title,
                 "reason": x.triggers[0].reason, "ltv": round(x.ltv, 2)} for x in top],
    }
