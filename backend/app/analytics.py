"""Аналитика пациентов: удержание по когортам, RFM, входная услуга, дни недели.

Чистые функции поверх историй визитов (как сегменты и датасет): одна и та же логика для страницы и отчёта.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from statistics import median

from .catalog import CATEGORY_TITLES, classify
from .economics import month_closed
from .segments import History, VisitRec

RETURN_WINDOW = 90  # дней: «вернулся» — второй визит в течение этого срока после первого
COHORT_MONTHS = 6
WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]


@dataclass(frozen=True)
class RfmSegment:
    code: str
    title: str
    description: str
    action: str


RFM_SEGMENTS = [
    RfmSegment("loyal", "Лояльные", "были недавно и приходят часто", "держать: гигиена по графику, без скидок"),
    RfmSegment("growing", "Растущие", "были недавно, 2–4 визита", "закрепить привычку: напомнить о следующем этапе"),
    RfmSegment("new", "Новые", "один визит за последние 3 месяца", "добиться второго визита в первые 3 месяца"),
    RfmSegment("cooling", "Ценные остывают", "приходили часто, но не были 3–6 месяцев", "позвонить лично"),
    RfmSegment("sleeping", "Засыпают", "1–4 визита, не были 3–6 месяцев", "мягкое напоминание по поводу"),
    RfmSegment("at_risk", "Были постоянными", "5+ визитов, но не были больше полугода", "персональное предложение от врача"),
    RfmSegment("lost", "Потерянные", "1–4 визита, не были больше полугода", "одна волна реактивации, потом не беспокоить"),
]


def _paid(v: VisitRec) -> float:
    return sum(i.amount for i in v.items)


def _month_key(d: date, plus: int = 0) -> str:
    total = d.year * 12 + d.month - 1 + plus
    return f"{total // 12}-{total % 12 + 1:02d}"


def rfm_code(days_since_last: int, visits: int) -> str:
    r = 3 if days_since_last <= 90 else 2 if days_since_last <= 180 else 1
    f = 3 if visits >= 5 else 2 if visits >= 2 else 1
    if r == 3:
        return {3: "loyal", 2: "growing", 1: "new"}[f]
    if r == 2:
        return "cooling" if f == 3 else "sleeping"
    return "at_risk" if f == 3 else "lost"


def entry_category(v: VisitRec) -> str:
    """Направление первого визита — по самой дорогой услуге; визит без услуг — осмотр."""
    if not v.items:
        return "diagnostics"
    return classify(max(v.items, key=lambda i: i.amount).service)


def _returned(h: History, as_of: date, paid: bool = False) -> bool | None:
    """Был ли повторный визит в окне после первого (paid — только с оплатой); None — окно не закрылось, судить рано."""
    first = h.visits[0].visit_date
    if first > as_of - timedelta(days=RETURN_WINDOW):
        return None
    return any((v.visit_date - first).days <= RETURN_WINDOW and (not paid or _paid(v) > 0) for v in h.visits[1:])


def _share(part: float, whole: float) -> float | None:
    return round(part / whole, 4) if whole else None


def build_analytics(histories: list[History], as_of: date) -> dict:
    hs = [h for h in histories if h.visits]
    revenue = sum(_paid(v) for h in hs for v in h.visits)
    first_revenue = sum(_paid(h.visits[0]) for h in hs)
    # Первый месяц выгрузок смешивает новых пациентов с давними (их прошлых визитов в данных нет) —
    # для показателей «первого визита» берём только тех, кто впервые пришёл позже
    start = _month_key(min(h.visits[0].visit_date for h in hs)) if hs else ""
    newcomers = [h for h in hs if _month_key(h.visits[0].visit_date) != start]
    gaps = [(h.visits[1].visit_date - h.visits[0].visit_date).days for h in newcomers if len(h.visits) >= 2]
    judged = [r for r in (_returned(h, as_of) for h in newcomers) if r is not None]
    judged_paid = [r for r in (_returned(h, as_of, paid=True) for h in newcomers) if r is not None]

    cohorts: dict[str, list[History]] = defaultdict(list)
    for h in hs:
        cohorts[_month_key(h.visits[0].visit_date)].append(h)
    # незаконченный месяц выгрузки занизил бы последние ячейки — считаем только закрытые месяцы
    last_month = _month_key(as_of) if month_closed(as_of) else _month_key(as_of, -1)
    cohort_rows = []
    for month in sorted(cohorts):
        group = cohorts[month]
        cells = []
        for k in range(1, COHORT_MONTHS + 1):
            key = _month_key(group[0].visits[0].visit_date, k)
            if key > last_month:
                cells.append(None)
                continue
            came = sum(any(_month_key(v.visit_date) == key for v in h.visits) for h in group)
            cells.append(round(came / len(group), 4))
        cohort_rows.append({"month": month, "patients": len(group), "retention": cells})

    rfm_patients: dict[str, list[float]] = defaultdict(list)
    for h in hs:
        code = rfm_code((as_of - h.visits[-1].visit_date).days, len(h.visits))
        rfm_patients[code].append(sum(_paid(v) for v in h.visits))
    rfm = [{"code": s.code, "title": s.title, "description": s.description, "action": s.action,
            "patients": len(rfm_patients[s.code]), "share": _share(len(rfm_patients[s.code]), len(hs)),
            "revenue": round(sum(rfm_patients[s.code]), 2), "revenue_share": _share(sum(rfm_patients[s.code]), revenue),
            "avg_ltv": round(sum(rfm_patients[s.code]) / len(rfm_patients[s.code]), 2) if rfm_patients[s.code] else 0}
           for s in RFM_SEGMENTS]

    entry: dict[str, list[History]] = defaultdict(list)
    for h in newcomers:
        entry[entry_category(h.visits[0])].append(h)
    entry_rows = []
    for cat, group in entry.items():
        flags = [r for r in (_returned(h, as_of) for h in group) if r is not None]
        entry_rows.append({"category": cat, "title": CATEGORY_TITLES.get(cat, cat), "patients": len(group),
                           "returned": _share(sum(flags), len(flags)), "judged": len(flags),
                           "avg_ltv": round(sum(_paid(v) for h in group for v in h.visits) / len(group), 2)})
    entry_rows.sort(key=lambda r: -r["patients"])

    visits_by_day: Counter[int] = Counter()
    revenue_by_day: Counter[int] = Counter()
    for h in hs:
        for v in h.visits:
            visits_by_day[v.visit_date.weekday()] += 1
            revenue_by_day[v.visit_date.weekday()] += _paid(v)

    return {
        "as_of": as_of,
        "first_date": min((h.visits[0].visit_date for h in hs), default=None),
        "start_month": start or None,  # первый месяц выгрузок: в его когорте и давние пациенты
        "kpi": {
            "patients": len(hs),
            "repeat_share": _share(sum(len(h.visits) >= 2 for h in hs), len(hs)),
            "one_visit_share": _share(sum(len(h.visits) == 1 for h in hs), len(hs)),
            "repeat_revenue_share": _share(revenue - first_revenue, revenue),
            "median_days_to_second": median(gaps) if gaps else None,
            "returned_90": _share(sum(judged), len(judged)),
            "returned_paid_90": _share(sum(judged_paid), len(judged_paid)),
            "returned_90_judged": len(judged),
        },
        "cohorts": cohort_rows,
        "rfm": rfm,
        "entry": entry_rows,
        "weekdays": [{"weekday": WEEKDAYS[d], "visits": visits_by_day[d], "revenue": round(revenue_by_day[d], 2)}
                     for d in range(7)],
    }
