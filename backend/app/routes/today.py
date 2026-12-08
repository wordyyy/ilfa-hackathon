"""Экран «Сегодня»: рабочий день менеджера одним запросом."""

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import current_user
from ..clock import clinic_today, day_start_utc
from ..db import Communication, Patient, Task, User, get_session
from ..profiles import recommendation_date
from ..segments import SEGMENTS
from .queue import _sorted_queue

router = APIRouter()
TOP = 5


@router.get("/api/today")
def today(session: Session = Depends(get_session), user: User = Depends(current_user)):
    day = clinic_today()
    open_tasks = select(func.count(Task.id)).where(Task.done.is_(False))
    ready = _sorted_queue(session, None, None, True, recommendation_date())
    start = day_start_utc()
    mine = select(func.count(Communication.id)).where(Communication.user_id == user.id, Communication.status == "sent")
    top = [choice.profile for choice in ready[:TOP]]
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
                 "first_name": names[x.patient_id].first_name, "segment": x.segment,
                 "segment_title": SEGMENTS[x.segment].title, "reason": x.triggers[0].reason, "ltv": round(x.ltv, 2),
                 "service": (x.triggers[0].evidence.service if x.triggers[0].evidence else None) or x.key_service,
                 "event_date": x.triggers[0].evidence.visit_date if x.triggers[0].evidence else None,
                 "days_since_last": x.days_since_last, "is_child": x.is_child} for x in top],
    }
