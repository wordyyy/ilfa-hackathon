"""Экономика возврата: база по сегментам и прогноз одной волны контактов.

Одна логика для страницы «Экономика» (API отдаёт базу и допущения, ползунки
пересчитывают во фронте той же формулой) и для отчёта к презентации (`app.cli report`).
"""

from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import asdict, dataclass
from datetime import timedelta
from statistics import mean

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import Visit, VisitItem
from .profiles import as_of, compute_profiles
from .segments import SEGMENTS


@dataclass(frozen=True)
class Assumptions:
    minutes_per_contact: float = 3   # время администратора на один контакт
    hourly_cost: float = 400         # стоимость часа администратора, ₽
    fixed_cost: float = 3000         # постоянные расходы на волну (сервер, поддержка), ₽
    margin: float = 0.4              # доля прибыли в выручке


DEFAULT_ASSUMPTIONS = Assumptions()


def round_half_up(x: float) -> int:
    """Как Math.round во фронте: 2.5 → 3 (встроенный round в Python даёт 2)."""
    return math.floor(x + 0.5)


def month_closed(day) -> bool:
    """Закончился ли месяц, в который попадает день (последний день месяца → да)."""
    return (day + timedelta(days=1)).month != day.month


def economics_base(session: Session) -> dict:
    """Размер сегментов, средний чек пациентов сегмента, допущения конверсии и затрат, средний месяц."""
    by_segment = defaultdict(list)
    for p in compute_profiles(session).values():
        if p.segment:
            by_segment[p.segment].append(p)

    def avg_check(code: str) -> float:
        checks = [p.ltv / p.paid_visits for p in by_segment[code] if p.paid_visits]
        return round(mean(checks), 2) if checks else 0.0

    today = as_of(session)
    month = func.strftime("%Y-%m", Visit.visit_date)
    # месяц последней даты берём, только если он закончился — иначе неполный месяц занизит базу
    stmt = (select(month, func.coalesce(func.sum(VisitItem.amount), 0))
            .outerjoin(VisitItem, VisitItem.visit_id == Visit.id))
    if not month_closed(today):
        stmt = stmt.where(month < today.strftime("%Y-%m"))
    last_months = session.execute(stmt.group_by(month).order_by(month.desc()).limit(3)).all()
    return {
        "as_of": today,
        "monthly_revenue": round(mean(r for _, r in last_months), 2) if last_months else 0,
        "assumptions": asdict(DEFAULT_ASSUMPTIONS),
        "segments": [{"code": s.code, "title": s.title, "count": len(by_segment[s.code]),
                      "avg_check": avg_check(s.code), "conversion": s.conversion} for s in SEGMENTS.values()],
    }


def forecast(base: dict, a: Assumptions = DEFAULT_ASSUMPTIONS) -> dict:
    """Одна волна контактов: вернутся = round(пациенты × конверсия), выручка = вернутся × средний чек."""
    rows = []
    for s in base["segments"]:
        if s["count"]:
            returned = round_half_up(s["count"] * s["conversion"])
            rows.append({**s, "returned": returned, "revenue": returned * s["avg_check"]})
    patients = sum(r["count"] for r in rows)
    revenue = sum(r["revenue"] for r in rows)
    cost = patients * a.minutes_per_contact / 60 * a.hourly_cost + a.fixed_cost
    profit = revenue * a.margin - cost
    return {
        "rows": rows, "patients": patients, "returned": sum(r["returned"] for r in rows),
        "revenue": revenue, "cost": cost, "profit": profit,
        "roi": profit / cost if cost else 0.0,
        "uplift": revenue / base["monthly_revenue"] if base["monthly_revenue"] else 0.0,
    }
