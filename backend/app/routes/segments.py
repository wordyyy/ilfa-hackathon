"""Сегменты пациентов в одном месте: по поведению (давность × частота), по поводу для связи
и по связке услуг (пришёл на первую услугу, а на обычно следующую за ней — нет).

Каталог показывает долю каждого сегмента, список — пациентов сегмента для рассылки или обзвона.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..db import Patient, get_session
from ..excel import sheet_response
from ..profiles import (
    as_of,
    begin_read_snapshot,
    compute_profiles,
    compute_recommendation_profiles,
    load_histories,
    recommendation_date,
)
from ..rfm import RFM_BY_CODE, RFM_SEGMENTS
from ..search import matching_ids
from ..segments import SEGMENTS, Profile
from ..service_links import build_links

router = APIRouter()
Kind = Literal["behavior", "reason", "link"]
EXPORT_COLUMNS = [("Пациент", 26), ("Телефон", 16), ("Согласие на сообщения", 23), ("Сегмент", 20), ("Повод для связи", 32),
                  ("Причина", 70), ("LTV, ₽", 12), ("Визитов", 9), ("Последний визит", 14), ("Дней без визита", 15)]


def _share(part: float, whole: float) -> float | None:
    return round(part / whole, 4) if whole else None


def _reachable_ids(session: Session) -> set[int]:
    """Кому можно написать: есть телефон или подключённый мессенджер и согласие на сообщения."""
    return set(session.scalars(select(Patient.id).where(
        or_(Patient.phone.is_not(None), Patient.telegram_chat_id.is_not(None), Patient.max_user_id.is_not(None)),
        Patient.marketing_consent.is_(True))))


def _tracked_links(session: Session) -> dict[str, dict]:
    """Частые связки услуг: по ним ведём список пациентов, кому стоит напомнить о следующей услуге."""
    return {x["code"]: x for x in build_links(load_histories(session), as_of(session)) if x["tracked"]}


def _in_segment(p: Profile, kind: str, code: str) -> bool:
    if kind == "behavior":
        return p.rfm == code
    return any(t.code == code for t in p.all_triggers)  # пациент может входить в несколько сегментов


def _segment(session: Session, kind: str, code: str, q: str | None = None) -> tuple[str, list[Profile]]:
    """Название сегмента и его пациенты (по убыванию выручки); неизвестный сегмент — 404."""
    profiles = (compute_recommendation_profiles(session, recommendation_date())
                if kind == "reason" else compute_profiles(session))
    if kind == "link":
        link = _tracked_links(session).get(code)
        if link is None:
            raise HTTPException(404, "Сегмент не найден")
        title, items = link["title"], [profiles[i] for i in link["candidates"] if i in profiles]
    else:
        known = RFM_BY_CODE if kind == "behavior" else SEGMENTS if kind == "reason" else {}
        if code not in known:
            raise HTTPException(404, "Сегмент не найден")
        title, items = known[code].title, [p for p in profiles.values() if _in_segment(p, kind, code)]
    if q and q.strip():
        found = set(matching_ids(session, q))
        items = [p for p in items if p.patient_id in found]
    items.sort(key=lambda p: (-p.ltv, p.patient_id))
    return title, items


@router.get("/api/segments/catalog")
def catalog(session: Session = Depends(get_session)):
    begin_read_snapshot(session)
    reason_cutoff = recommendation_date()
    by_id = compute_profiles(session)
    profiles = list(by_id.values())
    reasons = list(compute_recommendation_profiles(session, reason_cutoff).values())
    reachable = _reachable_ids(session)
    population = (len(profiles), sum(p.ltv for p in profiles))
    reason_population = (len(reasons), sum(p.ltv for p in reasons))

    def summary(group: list[Profile], totals: tuple[int, float] = population) -> dict:
        ltv = sum(p.ltv for p in group)
        return {"patients": len(group), "share": _share(len(group), totals[0]),
                "revenue_share": _share(ltv, totals[1]), "avg_ltv": round(ltv / len(group), 2) if group else 0,
                "reachable": sum(p.patient_id in reachable for p in group)}

    return {
        "as_of": as_of(session),
        "reason_as_of": reason_cutoff,
        "patients": len(profiles),
        "behavior": [{"code": s.code, "title": s.title, "description": s.description, "action": s.action, "offer": s.offer,
                      **summary([p for p in profiles if p.rfm == s.code])} for s in RFM_SEGMENTS],
        "reasons": [{"code": s.code, "title": s.title, "description": s.description,
                     **summary([p for p in reasons if _in_segment(p, "reason", s.code)], reason_population)}
                    for s in SEGMENTS.values()],
        # связка: base — пришли на первую услугу (и прошло 90 дней), happened — следующий визит был на вторую
        "links": [{"code": x["code"], "title": x["title"], "base": x["base"], "happened": x["happened"], "rate": x["rate"],
                   "description": "были на первой услуге, на вторую не пришли — стоит напомнить",
                   "action": f"сверить назначение и напомнить: {x['happened']} из {x['base']} пациентов после первой услуги "
                             "приходят на вторую в течение 90 дней",
                   "offer": "приглашение на следующий шаг лечения; скидка не нужна — это продолжение, а не акция",
                   **summary([by_id[i] for i in x["candidates"] if i in by_id])} for x in _tracked_links(session).values()],
    }


@router.get("/api/segments/{kind}/{code}/patients")
def segment_patients(kind: str, code: str, q: str | None = None, limit: int = Query(25, ge=1, le=200),
                     offset: int = Query(0, ge=0), session: Session = Depends(get_session)):
    title, members = _segment(session, kind, code, q)
    page = members[offset:offset + limit]
    patients = {p.id: p for p in session.scalars(select(Patient).where(Patient.id.in_([x.patient_id for x in page])))}
    items = []
    for x in page:
        p = patients[x.patient_id]
        reason = code if kind == "reason" else x.segment
        items.append({
            "id": p.id, "last_name": p.last_name, "first_name": p.first_name,
            "phone": p.phone if p.marketing_consent else None,  # список для рассылки: без согласия телефон не показываем
            "consent": p.marketing_consent, "visits": x.visits, "last_visit": x.last_visit,
            "days_since_last": x.days_since_last, "ltv": round(x.ltv, 2),
            "behavior": RFM_BY_CODE[x.rfm].title, "reason": SEGMENTS[reason].title if reason else None,
        })
    return {"total": len(members), "items": items, "segment": {"kind": kind, "code": code, "title": title}}


@router.get("/api/segments/{kind}/{code}/export")
def export_segment(kind: str, code: str, q: str | None = None, session: Session = Depends(get_session)):
    _, members = _segment(session, kind, code, q)
    patients = {p.id: p for p in session.scalars(select(Patient))}
    rows = []
    for x in members:
        p = patients[x.patient_id]
        reason = code if kind == "reason" else x.segment
        trigger = next((t for t in x.all_triggers if t.code == reason), None)
        rows.append([f"{p.last_name} {p.first_name}", (p.phone or None) if p.marketing_consent else None,
                     "да" if p.marketing_consent else "нет", RFM_BY_CODE[x.rfm].title,
                     SEGMENTS[reason].title if reason else None, trigger.reason if trigger else None,
                     round(x.ltv), x.visits, x.last_visit, x.days_since_last])
    return sheet_response("Сегмент", EXPORT_COLUMNS, rows, f"ilfa-segment-{code}.xlsx")
