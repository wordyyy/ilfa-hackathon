from collections import Counter
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..clock import clinic_today
from ..db import Communication, Patient, Task, get_session
from ..excel import sheet_response
from ..profiles import (
    begin_read_snapshot,
    compute_recommendation_profile,
    compute_recommendation_profiles,
    recommendation_date,
)
from ..recommender import OutreachChoice, select_outreach
from ..search import matching_ids
from ..segments import SEGMENTS, Profile
from .templates import outreach_catalog

router = APIRouter()
RECENT_CONTACT_DAYS = 30
# После итога «записался» пациент ждёт визита, после «отказался» его не беспокоят полгода
OUTCOME_PAUSE_DAYS = {"booked": 60, "declined": 180}
REVIEW_SEGMENT = "needs_review"
REVIEW_TITLE = "Требуется сверка"
QueueOrder = Literal["priority", "deadline", "last_contact"]


def _queue(session: Session, cutoff: date) -> list[OutreachChoice]:
    begin_read_snapshot(session)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    contacted = set(session.scalars(select(Communication.patient_id).where(
        Communication.status == "sent", Communication.created_at >= now - timedelta(days=RECENT_CONTACT_DAYS))))
    for outcome, days in OUTCOME_PAUSE_DAYS.items():
        contacted |= set(session.scalars(select(Communication.patient_id).where(
            Communication.status == "sent", Communication.outcome == outcome,
            Communication.outcome_at >= now - timedelta(days=days))))
    snoozed = set(session.scalars(select(Task.patient_id).where(Task.done.is_(False), Task.due_date > clinic_today())))
    skip = contacted | snoozed
    profiles = compute_recommendation_profiles(session, cutoff)
    templates = outreach_catalog(session)
    return [
        select_outreach(p, templates) for p in profiles.values()
        if (p.segment or p.review) and p.patient_id not in skip
    ]


def _reachable_ids(session: Session) -> set[int]:
    """Кому можно написать прямо сейчас: есть телефон и согласие на сообщения."""
    return set(session.scalars(select(Patient.id).where(Patient.phone != "", Patient.marketing_consent.is_(True))))


def _queue_segment(choice: OutreachChoice) -> str:
    return choice.primary_segment or REVIEW_SEGMENT


def _queue_memberships(choice: OutreachChoice) -> set[str]:
    memberships = {_queue_segment(choice)}
    if choice.profile.comment_trigger is not None:
        memberships.add(choice.profile.comment_trigger.code)
    return memberships


def _queue_title(choice: OutreachChoice) -> str:
    segment = choice.primary_segment
    return SEGMENTS[segment].title if segment else REVIEW_TITLE


def _queue_reason(choice: OutreachChoice) -> str:
    review = choice.profile.review
    return review.reason if review is not None else choice.profile.triggers[0].reason


def _order(profile: Profile) -> tuple[float, int]:
    return -profile.priority, profile.patient_id


def _filtered_queue(session: Session, segment: str | None, q: str | None, cutoff: date) -> list[OutreachChoice]:
    if segment and segment not in SEGMENTS and segment != REVIEW_SEGMENT:
        raise HTTPException(422, "Неизвестный сегмент")
    items = _queue(session, cutoff)
    if segment:
        items = [choice for choice in items if segment in _queue_memberships(choice)]
    if q and q.strip():
        found = set(matching_ids(session, q))
        items = [choice for choice in items if choice.profile.patient_id in found]
    items.sort(key=lambda choice: _order(choice.profile))
    return items


# Готов к контакту: повод подтверждён, есть телефон и согласие. Без шаблона менеджер пишет своё сообщение
READY_STATUSES = {"ready", "no_template"}


def _queue_selection(
    session: Session, segment: str | None, q: str | None, cutoff: date, *, ready: bool, restricted: bool,
) -> tuple[list[OutreachChoice], int, int]:
    candidates = _filtered_queue(session, segment, q, cutoff)
    reachable = _reachable_ids(session)
    ready_choices = [
        choice for choice in candidates
        if choice.status in READY_STATUSES and choice.profile.patient_id in reachable
        and (segment is None or choice.primary_segment == segment)
    ]
    restricted_choices = [choice for choice in candidates if choice.profile.patient_id not in reachable]
    items = ready_choices if ready else restricted_choices if restricted else candidates
    return items, len(ready_choices), len(restricted_choices)


def _sorted_queue(
    session: Session, segment: str | None, q: str | None, ready: bool, cutoff: date, restricted: bool = False,
) -> list[OutreachChoice]:
    if not (ready or restricted):
        return _filtered_queue(session, segment, q, cutoff)
    items, _, _ = _queue_selection(session, segment, q, cutoff, ready=ready, restricted=restricted)
    return items


def _task_deadlines(session: Session, ids: list[int] | None = None) -> dict[int, date]:
    stmt = select(Task.patient_id, func.min(Task.due_date)).where(Task.done.is_(False)).group_by(Task.patient_id)
    if ids is not None:
        stmt = stmt.where(Task.patient_id.in_(ids))
    return {patient_id: due for patient_id, due in session.execute(stmt)}


def _last_contact_dates(session: Session) -> dict[int, datetime]:
    stmt = (select(Communication.patient_id, func.max(Communication.created_at))
            .where(Communication.status == "sent").group_by(Communication.patient_id))
    return {patient_id: contacted_at for patient_id, contacted_at in session.execute(stmt)}


def _order_key(profile: Profile, sort: QueueOrder, deadline: date | None, contacted_at: datetime | None):
    priority = _order(profile)
    if sort == "deadline":
        return (deadline is None, deadline or date.max, *priority)
    if sort == "last_contact":
        return (contacted_at is None, datetime.max - (contacted_at or datetime.min), *priority)
    return priority


def _apply_order(
    session: Session, items: list[OutreachChoice], sort: QueueOrder,
) -> tuple[dict[int, date], dict[int, datetime]]:
    deadlines = _task_deadlines(session) if sort == "deadline" else {}
    contacts = _last_contact_dates(session) if sort == "last_contact" else {}
    if sort != "priority":
        items.sort(key=lambda c: _order_key(
            c.profile, sort, deadlines.get(c.profile.patient_id), contacts.get(c.profile.patient_id),
        ))
    return deadlines, contacts


@router.get("/api/segments")
def segments(as_of: date | None = None, session: Session = Depends(get_session)):
    cutoff = as_of or recommendation_date()
    queue = _queue(session, cutoff)
    counts: Counter[str] = Counter()
    ltv: Counter[str] = Counter()
    for choice in queue:
        for code in _queue_memberships(choice):
            counts[code] += 1
            ltv[code] += choice.profile.ltv
    groups = [(s.code, s.title, s.description) for s in SEGMENTS.values()]
    groups.append((REVIEW_SEGMENT, REVIEW_TITLE, "Уточните сведения в связанных визитах"))
    return {
        "total": len(queue),
        "as_of": cutoff,
        "segments": [{"code": code, "title": title, "description": description, "count": counts[code],
                      "avg_ltv": round(ltv[code] / counts[code], 2) if counts[code] else 0}
                     for code, title, description in groups],
    }


def _queue_evidence(choice: OutreachChoice):
    """Событие-повод: визит, услуга и срок контроля, если он указан в истории."""
    p = choice.profile
    if p.review is not None:
        return p.review.evidence, None
    trigger = p.triggers[0] if p.triggers else None
    return (trigger.evidence if trigger else None), trigger


def _last_contacts(session: Session, ids: list[int]) -> dict[int, dict]:
    """Последнее отправленное сообщение каждого пациента: когда, каким каналом, чем закончилось."""
    out: dict[int, dict] = {}
    rows = session.scalars(select(Communication).where(Communication.patient_id.in_(ids), Communication.status == "sent")
                           .order_by(Communication.created_at.desc(), Communication.id.desc()))
    for c in rows:
        out.setdefault(c.patient_id, {"date": c.created_at, "channel": c.channel, "outcome": c.outcome})
    return out


def _queue_item(
    choice: OutreachChoice, patient: Patient, last_contact: dict | None, task_due_date: date | None, day: date,
) -> dict:
    p = choice.profile
    evidence, trigger = _queue_evidence(choice)
    return {
        "patient_id": p.patient_id, "last_name": patient.last_name, "first_name": patient.first_name,
        "sex": p.sex, "phone": patient.phone, "marketing_consent": patient.marketing_consent,
        "status": choice.status, "primary_segment": choice.primary_segment, "segment": _queue_segment(choice),
        "segment_title": _queue_title(choice), "reason": _queue_reason(choice),
        "other_segments": [t.code for t in p.all_triggers if t.code != choice.primary_segment],
        "priority": round(p.priority, 1), "days_since_last": p.days_since_last, "last_visit": p.last_visit,
        "ltv": round(p.ltv, 2),
        "visits": p.visits, "is_child": p.is_child,
        # стоматологическая суть повода: какая услуга, когда был визит-основание, срок контроля
        "service": (evidence.service if evidence and evidence.service else None) or p.key_service,
        "event_date": evidence.visit_date if evidence else None,
        "event_days": trigger.days if trigger else None,
        "due_date": evidence.due_date if evidence else None,
        "task_due_date": task_due_date,
        "overdue": task_due_date is not None and task_due_date < day,
        "last_contact": last_contact,
        "last_contact_at": last_contact["date"] if last_contact is not None else None,
    }


@router.get("/api/queue")
def queue(segment: str | None = None, q: str | None = None, ready: bool = False, as_of: date | None = None,
          limit: int = Query(50, le=200), offset: int = 0, sort: QueueOrder = "priority", restricted: bool = False,
          session: Session = Depends(get_session)):
    cutoff = as_of or recommendation_date()
    items, ready_total, restricted_total = _queue_selection(
        session, segment, q, cutoff, ready=ready, restricted=restricted,
    )
    deadlines, _ = _apply_order(session, items, sort)
    page = items[offset: offset + limit]
    ids = [choice.profile.patient_id for choice in page]
    patients = {p.id: p for p in session.scalars(select(Patient).where(Patient.id.in_(ids)))}
    contacts = _last_contacts(session, ids)
    if sort != "deadline":
        deadlines = _task_deadlines(session, ids)
    day = clinic_today()
    rows = []
    for choice in page:
        pid = choice.profile.patient_id
        rows.append(_queue_item(choice, patients[pid], contacts.get(pid), deadlines.get(pid), day))
    return {
        "total": len(items),
        "ready_total": ready_total,
        "restricted_total": restricted_total,
        "as_of": cutoff,
        "items": rows,
    }


@router.get("/api/queue/next")
def next_patient(after: int, segment: str | None = None, q: str | None = None, ready: bool = False,
                 as_of: date | None = None, sort: QueueOrder = "priority", restricted: bool = False,
                 anchor_set: bool = False, after_due_date: date | None = None,
                 after_last_contact_at: datetime | None = None, session: Session = Depends(get_session)):
    """Следующий пациент в том же списке и порядке, что и очередь, даже если текущий из неё уже вышел."""
    cutoff = as_of or recommendation_date()
    items = _sorted_queue(session, segment, q, ready, cutoff, restricted)
    deadlines, contacts = _apply_order(session, items, sort)
    current = compute_recommendation_profile(session, after, cutoff)
    if current is None or not (current.segment or current.review or (anchor_set and sort != "priority")):
        nxt = next((choice for choice in items if choice.profile.patient_id != after), None)
    else:
        # Итог контакта или закрытие задачи меняют порядок. Сравниваем с датой из исходной строки.
        deadline = after_due_date if anchor_set else deadlines.get(after)
        contacted_at = after_last_contact_at if anchor_set else contacts.get(after)
        if contacted_at is not None and contacted_at.tzinfo is not None:
            contacted_at = contacted_at.astimezone(timezone.utc).replace(tzinfo=None)
        key = _order_key(current, sort, deadline, contacted_at)
        nxt = next((
            choice for choice in items
            if choice.profile.patient_id != after
            and _order_key(choice.profile, sort,
                           deadlines.get(choice.profile.patient_id), contacts.get(choice.profile.patient_id)) > key
        ), None)
    pid = nxt.profile.patient_id if nxt else None
    order_anchor = None
    if pid is not None:
        order_anchor = deadlines.get(pid) if sort == "deadline" else contacts.get(pid)
    return {"patient_id": pid, "order_anchor": order_anchor}


EXPORT_COLUMNS = [("Пациент", 26), ("Телефон", 16), ("Согласие", 10), ("Повод", 32), ("Причина", 70),
                  ("Другие поводы", 40), ("LTV, ₽", 12), ("Визитов", 9), ("Дней без визита", 15),
                  ("Приоритет", 10), ("Рекомендация", 18)]
EXPORT_STATUS = {"ready": "Есть шаблон", "no_template": "Нет шаблона", "needs_review": REVIEW_TITLE}


@router.get("/api/queue/export")
def export_queue(segment: str | None = None, q: str | None = None, ready: bool = False, as_of: date | None = None,
                 sort: QueueOrder = "priority", restricted: bool = False, session: Session = Depends(get_session)):
    items = _sorted_queue(session, segment, q, ready, as_of or recommendation_date(), restricted)
    _apply_order(session, items, sort)
    ids = [choice.profile.patient_id for choice in items]
    patients = {p.id: p for p in session.scalars(select(Patient).where(Patient.id.in_(ids)))}
    rows = []
    for choice in items:
        x = choice.profile
        p = patients[x.patient_id]
        rows.append([f"{p.last_name} {p.first_name}", (p.phone or "") if p.marketing_consent else "",
                     "да" if p.marketing_consent else "нет",
                     _queue_title(choice), _queue_reason(choice),
                     ", ".join(SEGMENTS[t.code].title for t in x.all_triggers if t.code != choice.primary_segment),
                     round(x.ltv), x.visits, x.days_since_last, round(x.priority, 1), EXPORT_STATUS[choice.status]])
    return sheet_response("Очередь", EXPORT_COLUMNS, rows, f"ilfa-queue-{segment or 'all'}.xlsx")
