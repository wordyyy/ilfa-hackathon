"""Сравнение врачей: сколько пациентов возвращается к врачу за 90 дней и какой у него средний чек.

Считается по всем услугам и отдельно по группам услуг — сравнивать врача стоит с коллегами
внутри группы. Определения — как в сводке аналитиков клиники:
  пациент врача — был хотя бы на одной его услуге группы;
  база 90 дней — первый визит к врачу по группе не позже даты среза − 90 дней (окно возврата закрылось);
  вернулся — ещё один день у того же врача по той же группе в течение 90 дней после первого;
  средний чек — сумма услуг врача по группе за один визит.
После первичной консультации ортодонта возвратом считается любой повторный визит к этому ортодонту.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta

from .segments import History
from .service_groups import ALL, GROUP_TITLES, PARENT, groups_of

RETURN_WINDOW = 90
MIN_BASE = 20  # при меньшей базе процент возврата — шум, такого врача не ставим в рейтинг
ANY_RETURN = {"ortho_consult"}  # возврат — любой визит к тому же врачу, а не повтор той же услуги


def _rate(part: int, whole: int) -> float | None:
    return round(part / whole, 4) if whole else None


def build_doctor_stats(histories: list[History], as_of: date) -> dict:
    days: dict[tuple[str, str], dict[int, set[date]]] = defaultdict(lambda: defaultdict(set))
    checks: dict[tuple[str, str], dict[tuple[int, int], float]] = defaultdict(lambda: defaultdict(float))
    for h in histories:
        for index, visit in enumerate(h.visits):
            for item in visit.items:
                if not item.doctor:
                    continue
                for group in (*groups_of(item.service), ALL):
                    key = (item.doctor, group)
                    days[key][h.patient_id].add(visit.visit_date)
                    checks[key][(h.patient_id, index)] += item.amount

    closed = as_of - timedelta(days=RETURN_WINDOW)
    rows = []
    for (doctor, group), patients in days.items():
        base = returned = 0
        for patient_id, dates in patients.items():
            first = min(dates)
            if first > closed:
                continue
            base += 1
            later = days[(doctor, ALL)][patient_id] if group in ANY_RETURN else dates
            returned += any(0 < (d - first).days <= RETURN_WINDOW for d in later)
        visits = checks[(doctor, group)]
        rows.append({"doctor": doctor, "group": group, "patients": len(patients), "base": base, "returned": returned,
                     "rate": _rate(returned, base), "avg_check": round(sum(visits.values()) / len(visits), 2),
                     "reliable": base >= MIN_BASE})

    order = list(GROUP_TITLES)
    rows.sort(key=lambda r: (order.index(r["group"]), -r["patients"], r["doctor"]))
    groups = []
    for code in order:
        group_rows = [r for r in rows if r["group"] == code]
        if not group_rows:
            continue
        rated = [r for r in group_rows if r["reliable"]]
        base, returned = sum(r["base"] for r in rated), sum(r["returned"] for r in rated)
        # лучший по возврату называется, только когда есть с кем сравнивать
        best = max(rated, key=lambda r: (r["rate"], r["base"]))["doctor"] if len(rated) >= 2 else None
        groups.append({"code": code, "title": GROUP_TITLES[code], "parent": PARENT.get(code), "doctors": len(group_rows),
                       "rated": len(rated), "rate": _rate(returned, base), "best": best})
    return {"as_of": as_of, "window": RETURN_WINDOW, "min_base": MIN_BASE, "groups": groups, "rows": rows}
