"""Результаты возврата — факт по отметкам менеджеров и визитам из выгрузок.

Правила те же, что в журнале: пациент считается один раз, по первому сообщению в периоде; «записался» — итог
контакта «записался»; «вернулся» — визит строго после дня этого сообщения; выручка — сумма услуг таких визитов.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, time, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .clock import clinic_today, clinic_tz, local_date
from .db import Communication, User, Visit, VisitItem
from .profiles import as_of
from .segments import SEGMENTS

OUTCOME_KEYS = ("no_answer", "callback", "booked", "declined")


def _rate(part: int, whole: int) -> float:
    return round(part / whole, 3) if whole else 0.0


def _group(contacted: int, booked: int, returned: int, revenue: float) -> dict:
    return {"contacted": contacted, "booked": booked, "returned": returned, "revenue": round(revenue, 2),
            "booked_rate": _rate(booked, contacted), "conversion": _rate(returned, contacted)}


def results(session: Session, days: int | None = None) -> dict:
    since = clinic_today() - timedelta(days=days - 1) if days else None  # «7 дней» — сегодня и шесть предыдущих
    query = select(Communication).where(Communication.status == "sent")
    if since is not None:  # начало дня клиники в UTC — так в базе хранится время отметок, фильтр идёт по индексу
        start = datetime.combine(since, time.min, clinic_tz()).astimezone(timezone.utc).replace(tzinfo=None)
        query = query.where(Communication.created_at >= start)
    sent = session.scalars(query.order_by(Communication.created_at, Communication.id)).all()

    first: dict[int, Communication] = {}  # пациент → первое сообщение в периоде
    booked: set[int] = set()
    outcomes = dict.fromkeys((*OUTCOME_KEYS, "none"), 0)
    messages_by_user: dict[int | None, int] = defaultdict(int)
    for c in sent:
        first.setdefault(c.patient_id, c)
        if c.outcome == "booked":
            booked.add(c.patient_id)
        outcomes[c.outcome if c.outcome in OUTCOME_KEYS else "none"] += 1
        messages_by_user[c.user_id] += 1

    revenue: dict[int, float] = defaultdict(float)  # выручка визитов после первого сообщения
    returned: set[int] = set()
    if first:
        rows = session.execute(
            select(Visit.patient_id, Visit.visit_date, VisitItem.amount)
            .outerjoin(VisitItem, VisitItem.visit_id == Visit.id)
            .where(Visit.patient_id.in_(first))).all()
        for pid, day, amount in rows:
            if day > local_date(first[pid].created_at):
                returned.add(pid)
                revenue[pid] += amount or 0

    def summary(pids: set[int]) -> dict:
        return _group(len(pids), len(pids & booked), len(pids & returned), sum(revenue[p] for p in pids))

    by_segment: dict[str | None, set[int]] = defaultdict(set)
    by_user: dict[int | None, set[int]] = defaultdict(set)
    for pid, c in first.items():
        by_segment[c.segment].add(pid)
        by_user[c.user_id].add(pid)

    segments = []
    for code, pids in by_segment.items():
        seg = SEGMENTS.get(code or "")
        segments.append({"code": code, "title": seg.title if seg else "Без повода",
                         "assumed": seg.conversion if seg else None} | summary(pids))
    segments.sort(key=lambda s: (-s["contacted"], s["title"]))

    names = dict(session.execute(select(User.id, User.name)).all())
    # в таблице все, кто отмечал отправку, — и те, кто только писал повторно чужим пациентам
    managers = [{"user_id": uid, "name": names.get(uid, "Без автора") if uid else "Без автора",
                 "messages": count} | summary(by_user.get(uid, set())) for uid, count in messages_by_user.items()]
    managers.sort(key=lambda m: (-m["contacted"], m["name"]))

    return {
        "days": days,
        "since": since,
        "visits_as_of": as_of(session),
        "totals": {"messages": len(sent)} | summary(set(first)),
        "outcomes": outcomes,
        "by_segment": segments,
        "by_manager": managers,
    }
