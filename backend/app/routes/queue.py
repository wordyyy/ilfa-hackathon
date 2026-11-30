from collections import Counter
from datetime import datetime, timedelta, timezone
from io import BytesIO

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from openpyxl import Workbook
from openpyxl.styles import Font
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..clock import clinic_today
from ..db import Communication, Patient, Task, get_session
from ..profiles import as_of, compute_profiles
from ..search import matching_ids
from ..segments import SEGMENTS, Profile

router = APIRouter()
RECENT_CONTACT_DAYS = 30
# После итога «записался» пациент ждёт визита, после «отказался» его не беспокоят полгода
OUTCOME_PAUSE_DAYS = {"booked": 60, "declined": 180}


def _queue(session: Session) -> list[Profile]:
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    contacted = set(session.scalars(select(Communication.patient_id).where(
        Communication.status == "sent", Communication.created_at >= now - timedelta(days=RECENT_CONTACT_DAYS))))
    for outcome, days in OUTCOME_PAUSE_DAYS.items():
        contacted |= set(session.scalars(select(Communication.patient_id).where(
            Communication.status == "sent", Communication.outcome == outcome,
            Communication.outcome_at >= now - timedelta(days=days))))
    snoozed = set(session.scalars(select(Task.patient_id).where(Task.done.is_(False), Task.due_date > clinic_today())))
    skip = contacted | snoozed
    return [p for p in compute_profiles(session).values() if p.segment and p.patient_id not in skip]


def _reachable_ids(session: Session) -> set[int]:
    """Кому можно написать прямо сейчас: есть телефон и согласие на сообщения."""
    return set(session.scalars(select(Patient.id).where(Patient.phone.is_not(None), Patient.marketing_consent.is_(True))))


def _filtered_queue(session: Session, segment: str | None, q: str | None) -> list[Profile]:
    if segment and segment not in SEGMENTS:
        raise HTTPException(422, "Неизвестный сегмент")
    items = _queue(session)
    if segment:
        items = [p for p in items if p.segment == segment]
    if q and q.strip():
        found = set(matching_ids(session, q))
        items = [p for p in items if p.patient_id in found]
    items.sort(key=lambda p: (-p.priority, p.patient_id))
    return items


def _sorted_queue(session: Session, segment: str | None, q: str | None = None, ready: bool = False) -> list[Profile]:
    items = _filtered_queue(session, segment, q)
    if ready:
        reachable = _reachable_ids(session)
        items = [p for p in items if p.patient_id in reachable]
    return items


@router.get("/api/segments")
def segments(session: Session = Depends(get_session)):
    queue = _queue(session)
    counts = Counter(p.segment for p in queue)
    ltv: dict[str, float] = {}
    for p in queue:
        ltv[p.segment] = ltv.get(p.segment, 0) + p.ltv
    return {
        "total": len(queue),
        "as_of": as_of(session),  # от этой даты считается «N дней назад» в очереди
        "segments": [{"code": s.code, "title": s.title, "description": s.description, "count": counts[s.code],
                      "avg_ltv": round(ltv.get(s.code, 0) / counts[s.code], 2) if counts[s.code] else 0}
                     for s in SEGMENTS.values()],
    }


@router.get("/api/queue")
def queue(segment: str | None = None, q: str | None = None, ready: bool = False,
          limit: int = Query(50, le=200), offset: int = 0, session: Session = Depends(get_session)):
    candidates = _filtered_queue(session, segment, q)
    reachable = _reachable_ids(session)
    ready_total = sum(p.patient_id in reachable for p in candidates)
    items = [p for p in candidates if p.patient_id in reachable] if ready else candidates
    page = items[offset: offset + limit]
    patients = {p.id: p for p in session.scalars(select(Patient).where(Patient.id.in_([x.patient_id for x in page])))}
    return {
        "total": len(items),
        "ready_total": ready_total,  # сколько из выборки можно взять в работу: есть телефон и согласие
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


@router.get("/api/queue/next")
def next_patient(after: int, segment: str | None = None, q: str | None = None, ready: bool = False,
                 session: Session = Depends(get_session)):
    """Следующий пациент в том же списке и порядке, что и очередь, — даже если текущий из неё уже вышел."""
    items = _sorted_queue(session, segment, q, ready)
    current = compute_profiles(session, [after]).get(after)
    if current is None or not current.segment:  # текущего нет в расчёте — начинаем с начала списка
        nxt = next((p for p in items if p.patient_id != after), None)
    else:
        key = (-current.priority, current.patient_id)
        nxt = next((p for p in items if (-p.priority, p.patient_id) > key), None)
    return {"patient_id": nxt.patient_id if nxt else None}


EXPORT_COLUMNS = [("Пациент", 26), ("Телефон", 16), ("Согласие", 10), ("Повод", 32), ("Причина", 70),
                  ("Другие поводы", 40), ("LTV, ₽", 12), ("Визитов", 9), ("Дней без визита", 15), ("Приоритет", 10)]


@router.get("/api/queue/export")
def export_queue(segment: str | None = None, q: str | None = None, ready: bool = False,
                 session: Session = Depends(get_session)):
    items = _sorted_queue(session, segment, q, ready)
    patients = {p.id: p for p in session.scalars(select(Patient).where(Patient.id.in_([x.patient_id for x in items])))}
    wb = Workbook()
    ws = wb.active
    ws.title = "Очередь"
    ws.append([name for name, _ in EXPORT_COLUMNS])
    for cell in ws[1]:
        cell.font = Font(bold=True)
    for x in items:
        p = patients[x.patient_id]
        ws.append([f"{p.last_name} {p.first_name}", (p.phone or "") if p.marketing_consent else "",
                   "да" if p.marketing_consent else "нет",
                   SEGMENTS[x.segment].title, x.triggers[0].reason,
                   ", ".join(SEGMENTS[t.code].title for t in x.triggers[1:]),
                   round(x.ltv), x.visits, x.days_since_last, round(x.priority, 1)])
    for row in ws.iter_rows(min_row=2):
        for cell in row:  # имя или комментарий из выгрузки, начинающиеся с «=», не должны стать формулой
            if isinstance(cell.value, str) and cell.value.startswith("="):
                cell.data_type = "s"
    for i, (_, width) in enumerate(EXPORT_COLUMNS):
        ws.column_dimensions[chr(ord("A") + i)].width = width
    ws.freeze_panes = "A2"
    buf = BytesIO()
    wb.save(buf)
    return Response(buf.getvalue(),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="ilfa-queue-{segment or "all"}.xlsx"'})
