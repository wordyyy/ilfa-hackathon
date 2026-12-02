"""Связки услуг: что обычно идёт следом за первым визитом — и кому об этом стоит напомнить.

Связка A → B: пациент впервые пришёл на услугу группы A, а следующий визит в течение 90 дней
был на услугу группы B. Если связка частая, а пациент после A на B так и не пришёл —
это повод напомнить (например, после консультации не пришёл на диагностику).
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from datetime import date, timedelta

from .segments import History
from .service_groups import GROUP_TITLES, MAIN_GROUPS, main_group

LINK_WINDOW = 90     # дней от первого визита до следующего
CHECK_AFTER = 30     # дней тишины, после которых пациента пора сверить
MIN_HAPPENED = 30    # связка отслеживается, если состоялась хотя бы у стольких пациентов
# В последнем комментарии сказано, что продолжение не нужно — такого пациента не беспокоим
_CLOSED = re.compile(r"санирован|лечение (?:завершено|окончено|закончено)|не нуждается|не требуется|отказ|переех|противопоказ")


def link_code(first: str, following: str) -> str:
    return f"{first}__{following}"


def _day_groups(h: History) -> dict[date, set[str]]:
    out: dict[date, set[str]] = defaultdict(set)
    for visit in h.visits:
        out[visit.visit_date]  # день без услуг тоже считается визитом
        for item in visit.items:
            group = main_group(item.service)
            if group:
                out[visit.visit_date].add(group)
    return out


def build_links(histories: list[History], as_of: date) -> list[dict]:
    """Связки по убыванию числа состоявшихся; `candidates` — id пациентов, кому стоит напомнить."""
    base: Counter[str] = Counter()
    happened: Counter[tuple[str, str]] = Counter()
    waiting: dict[tuple[str, str], list[int]] = defaultdict(list)
    closed_window = as_of - timedelta(days=LINK_WINDOW)
    for h in histories:
        if not h.visits:
            continue
        groups = _day_groups(h)
        order = sorted(groups)
        first, following = order[0], order[1] if len(order) > 1 else None
        ever = set().union(*groups.values())
        last = h.visits[-1]
        quiet = (as_of - last.visit_date).days >= CHECK_AFTER and not _CLOSED.search((last.comment or "").lower())
        for a in groups[first]:
            if first <= closed_window:
                base[a] += 1
                if following and (following - first).days <= LINK_WINDOW:
                    for b in groups[following] - groups[first]:
                        happened[(a, b)] += 1
            if quiet:
                for b in MAIN_GROUPS:
                    if b != a and b not in ever:
                        waiting[(a, b)].append(h.patient_id)
    links = []
    for (a, b), count in happened.items():
        links.append({
            "code": link_code(a, b), "first": a, "next": b,
            "title": f"{GROUP_TITLES[a]} → {GROUP_TITLES[b].lower()}",
            "base": base[a], "happened": count, "rate": round(count / base[a], 4) if base[a] else None,
            "tracked": count >= MIN_HAPPENED, "candidates": waiting.get((a, b), []),
        })
    links.sort(key=lambda x: (-x["happened"], x["code"]))
    return links
