"""Фоновая классификация комментария по связанным визитам пациента."""
from __future__ import annotations

import asyncio
import logging
import os
import re
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlsplit

import httpx
from sqlalchemy import select, update

from .catalog import classify
from .db import CommentSegmentation, SessionLocal
from .decision import DECISION_URL
from .history_evidence import assess_history, identity_review
from .profiles import begin_read_snapshot, load_histories, recommendation_date, resolved_reviews, vip_threshold
from .segments import History, Profile, VisitRec, build_profile

_LOG = logging.getLogger("uvicorn.error.ilfa.comment_segmentation")
OPTIONS = {
    "unfinished": "Явно указан незавершённый лечебный этап или рекомендовано продолжение конкретной процедуры.",
    "implant_control": "Явно рекомендован контроль после имплантации.",
    "ortho_missed": "Явно требуется следующий ортодонтический контроль или коррекция.",
    "hygiene_due": "Явно рекомендована профессиональная гигиена.",
    "none": "Нет ясного повода, указана лишь выполненная услуга, отмена, условие или обсуждение.",
}
_TOPIC_WORDS = {
    "unfinished": re.compile(r"лечен|временн|корон|пломб|канал|кариес|этап|продолж"),
    "implant_control": re.compile(r"имплант"),
    "ortho_missed": re.compile(r"ортодонт|брекет|коррекц"),
    "hygiene_due": re.compile(r"гигиен|чистк"),
}
_NEGATION_OR_CONDITION = re.compile(
    r"\b(?:не\s+(?:нуж[а-я]*|треб[а-я]*|рекоменд[а-я]*|назнач[а-я]*)|"
    r"отмен[а-я]*|отказ[а-я]*|если|при\s+необходим[а-я]*)\b"
)
# Пропускаем медицинские слова и маркеры контекста, без имён, номеров и произвольного текста.
_COMMENT_WORDS = re.compile(
    r"\b(?:не|нет|без|если|для|при|после|до|пока|через|только|необходим[а-я]*|треб[а-я]*|"
    r"возможн[а-я]*|рекоменд[а-я]*|назнач[а-я]*|"
    r"отмен[а-я]*|отказ[а-я]*|запис[а-я]*|обсуд[а-я]*|жд[а-я]*|нуж[а-я]*|план[а-я]*|этап[а-я]*|"
    r"процедур[а-я]*|лечен[а-я]*|сдела[а-я]*|выполн[а-я]*|прове[а-я]*|заверш[а-я]*|продолж[а-я]*|"
    r"временн[а-я]*|постоянн[а-я]*|конструкц[а-я]*|корон[а-я]*|пломб[а-я]*|кариес[а-я]*|канал[а-я]*|"
    r"удален[а-я]*|удалить|имплант[а-я]*|ортодонт[а-я]*|брекет[а-я]*|снят[а-я]*|коррекц[а-я]*|"
    r"контрол[а-я]*|профгигиен[а-я]*|гигиен[а-я]*|чистк[а-я]*|осмотр[а-я]*)\b",
)


def enabled() -> bool:
    return os.getenv("ILFA_DECISION_ENABLED", "").strip().lower() in {"1", "true", "yes", "on"}


def _categories(visit: VisitRec) -> list[str]:
    return sorted({classify(item.service) for item in visit.items if item.qty > 0} - {"other"})


def _payload(history: History, focus: VisitRec, profile: Profile) -> dict | None:
    clauses = re.split(r"[.;!?\n]+", (focus.comment or "")[:2000].lower().replace("ё", "е"))
    comment = [" ".join(_COMMENT_WORDS.findall(clause)[:22])[:160] for clause in clauses[:8]]
    if not any(comment):
        return None
    focus_categories = _categories(focus)
    nodes = [
        {"days_from_comment": (visit.visit_date - focus.visit_date).days, "categories": _categories(visit)}
        for visit in history.visits if visit is not focus
    ]
    # По каждой стороне визита ищем связь по категории, затем по близости даты.
    nodes.sort(key=lambda node: (
        not set(focus_categories).intersection(node["categories"]), abs(node["days_from_comment"]),
    ))
    before = [node for node in nodes if node["days_from_comment"] < 0][:3]
    after = [node for node in nodes if node["days_from_comment"] > 0][:3]
    return {
        "state": {
            "comment_clauses": [clause for clause in comment if clause],
            "services_at_visit": focus_categories,
            "related_visits": sorted(before + after, key=lambda node: node["days_from_comment"]),
            "crm": {
                "behavior_segment": profile.rfm,
                "primary_segment": profile.segment if profile.review is None else None,
                "segments": {trigger.code: trigger.days for trigger in profile.triggers},
            },
        },
        "questions": {"segment": {
            "type": "choice",
            "instructions": (
                "Найди в комментарии один явно зафиксированный повод. История услуг нужна для контекста. "
                "Решение CRM — справка. Выбирай по комментарию, даже если твой ответ отличается от CRM. "
                "Само наличие услуги в истории не означает новое назначение. Если данных мало, выбери none."
            ),
            "criteria": OPTIONS,
        }},
    }


async def _classify(payload: dict) -> str | None:
    url = os.getenv("ILFA_DECISION_URL", DECISION_URL)
    if urlsplit(url).hostname not in {"decision", "localhost", "127.0.0.1", "::1"}:
        raise ValueError("Expected a local model host")
    async with asyncio.timeout(45):
        async with httpx.AsyncClient(timeout=45, trust_env=False) as client:
            response = await client.post(url, json=payload)
            response.raise_for_status()
    answer = response.json()["answers"]["segment"]["choice"]
    return _admit_segment(payload["state"], answer)


def _admit_segment(state: dict, answer: str) -> str | None:
    if answer not in OPTIONS:
        raise ValueError("Unknown comment segment")
    if answer == "none":
        return None
    related = [clause for clause in state["comment_clauses"] if _TOPIC_WORDS[answer].search(clause)]
    if any(_NEGATION_OR_CONDITION.search(clause) for clause in related):
        return None
    if answer in state["crm"]["segments"] and not related:
        return None
    return answer


async def process_one(session_factory=SessionLocal) -> bool:
    """Обработать одну импортированную историю. Модель вызывается вне транзакции SQLite."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    payload = None
    with session_factory() as session:
        begin_read_snapshot(session)
        job = session.scalar(select(CommentSegmentation)
                             .where(CommentSegmentation.checked_through.is_(None),
                                    CommentSegmentation.next_attempt_at <= now)
                             .order_by(CommentSegmentation.next_attempt_at, CommentSegmentation.patient_id).limit(1))
        if job is None:
            return False
        patient_id, revision = job.patient_id, job.revision
        history = next(iter(load_histories(session, [patient_id])), None)
        focus = next((visit for visit in history.visits if visit.number == job.visit_number), None) if history else None
        if history and focus is None:
            focus = next((visit for visit in reversed(history.visits) if visit.comment), None)
        if history is None:
            values = {"checked_through": date.min, "segment": None}
        else:
            cutoff = max(recommendation_date(), history.visits[-1].visit_date)
            resolved = resolved_reviews(session, [patient_id]).get(patient_id, set())
            identity_conflict = identity_review(history, resolved) is not None
            values = {
                "checked_through": cutoff, "visit_number": focus.number if focus else None, "segment": None,
            }
            if focus and not identity_conflict:
                profile = build_profile(history, cutoff, vip_threshold(session, cutoff=cutoff), include_triggers=False)
                assess_history(history, profile, cutoff, resolved)
                payload = _payload(history, focus, profile)
    if payload is not None:
        with session_factory() as session:
            claimed = session.execute(update(CommentSegmentation).where(
                CommentSegmentation.patient_id == patient_id,
                CommentSegmentation.revision == revision,
                CommentSegmentation.checked_through.is_(None),
                CommentSegmentation.next_attempt_at <= now,
            ).values(next_attempt_at=now + timedelta(minutes=2))).rowcount
            session.commit()
        if not claimed:
            return True
        try:
            values["segment"] = await _classify(payload)
        except (httpx.HTTPError, TimeoutError, ValueError, KeyError, TypeError):
            _LOG.warning("Comment segmentation unavailable; will retry")
            values = {"next_attempt_at": datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(minutes=1)}
    with session_factory() as session:
        session.execute(update(CommentSegmentation).where(
            CommentSegmentation.patient_id == patient_id,
            CommentSegmentation.revision == revision,
        ).values(**values))
        session.commit()
    return True


async def process_pending() -> None:
    while True:
        try:
            if await process_one():
                await asyncio.sleep(0)
                continue
        except Exception:
            _LOG.exception("Unable to process pending comment segmentation")
        await asyncio.sleep(3)
