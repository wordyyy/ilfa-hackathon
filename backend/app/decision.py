"""Выбор допустимого шаблона через System One с резервом по правилам CRM."""

from __future__ import annotations

import asyncio
import logging
import math
import os
from dataclasses import dataclass, replace
from threading import Lock
from time import perf_counter
from typing import Literal

import httpx

from .catalog import CATEGORIES
from .recommender import AUDIENCES, Recommendation, recommend
from .segments import SEGMENTS

DECISION_URL = "http://decision:9931/v1/systemone"
DECISION_TIMEOUT = 40.0
_REVIEW = "review"
_SLOT = Lock()
_LOG = logging.getLogger("uvicorn.error.ilfa.decision")
_SEEDED_TEMPLATE_INTENTS = {
    ("unfinished_any", "unfinished", "any"): "Уточнить актуальность рекомендации и предложить обсудить следующий шаг",
    ("unfinished_vip", "unfinished", "vip"): "Предложить обсудить рекомендацию и попросить назвать удобные дни",
    ("implant_any", "implant_control", "any"): "Уточнить актуальность контрольного визита после имплантации и предложить время",
    ("ortho_any", "ortho_missed", "any"): "Предложить подобрать время для ортодонтической коррекции",
    ("ortho_child", "ortho_missed", "child"): "Предложить ортодонтическую коррекцию после школы",
    ("vip_any", "vip_cooling", "vip"): "Пригласить на осмотр и предложить ответить для подбора времени",
    ("kids_child", "kids_checkup", "child"): "Предложить профилактический детский осмотр в игровой форме",
    ("hygiene_any", "hygiene_due", "any"): "Напомнить о профилактической чистке и предложить подобрать время",
    ("hygiene_female", "hygiene_due", "female"): "Предложить профессиональную гигиену для удаления налёта",
    ("hygiene_only_any", "hygiene_only", "any"): "Предложить осмотр на кариес после визита на гигиену",
    ("one_time_any", "one_time", "any"): "Уточнить, остались ли вопросы после первого визита, и предложить осмотр",
    ("lapsed_any", "lapsed", "any"): "Предложить профилактический осмотр после длительного перерыва",
    ("lapsed_male", "lapsed", "male"): "Предложить короткий осмотр до или после работы",
}

DecisionSource = Literal["rules", "kev-4b"]


@dataclass(frozen=True)
class DecisionResult:
    recommendations: list[Recommendation]
    source: DecisionSource
    duration_ms: int
    needs_review: bool = False


def _payload(features: dict, candidates: list[Recommendation], templates: list[dict]) -> dict:
    by_id = {template["id"]: template for template in templates}
    criteria = {_REVIEW: "Передать выбор менеджеру на ручную сверку."}
    segments = set()
    for candidate in candidates:
        template = by_id[candidate.template_id]
        segment, audience = template["segment"], template["audience"]
        if type(candidate.template_id) is not int or segment not in SEGMENTS or audience not in AUDIENCES:
            raise ValueError("Invalid candidate metadata")
        segments.add(segment)
        # Код из каталога служит только ключом к фиксированному описанию.
        intent = _SEEDED_TEMPLATE_INTENTS.get((template.get("code"), segment, audience), SEGMENTS[segment].title)
        criteria[str(candidate.template_id)] = f"{intent}. Аудитория — {AUDIENCES[audience]}."

    recency = features["days_since_last"]
    state = {
        "segments": [code for code in features["segments"] if code in segments],
        "categories": [code for code in CATEGORIES if code in features["categories"]],
        "days_since_last": recency if type(recency) is int and recency >= 0 else None,
    }
    ages = features.get("days_by_reason", {})
    if reason_ages := {
        code: ages[code] for code in state["segments"]
        if code in ages and type(ages[code]) is int and ages[code] >= 0
    }:
        state["days_by_reason"] = reason_ages
    return {
        "state": state,
        "questions": {"template": {
            "type": "choice",
            "instructions": "Какой допустимый шаблон лучше соответствует этому поводу? При сомнении выбери review.",
            "criteria": criteria,
        }},
    }


def _rank(answer: object, candidates: list[Recommendation]) -> list[Recommendation] | None:
    if not isinstance(answer, dict) or answer.get("type", "choice") != "choice":
        raise ValueError("Unexpected answer type")
    choice = answer.get("choice")
    if choice == _REVIEW:
        return None

    by_id = {str(candidate.template_id): candidate for candidate in candidates}
    if not isinstance(choice, str) or choice not in by_id:
        raise ValueError("Unknown choice")
    probabilities = answer.get("probabilities")
    if not isinstance(probabilities, dict) or probabilities.keys() != by_id.keys() | {_REVIEW}:
        raise ValueError("Unexpected probability options")
    if any(type(score) not in (int, float) or not 0 <= score <= 1 for score in probabilities.values()):
        raise ValueError("Invalid probability")
    if not math.isclose(sum(probabilities.values()), 1, abs_tol=0.001):
        raise ValueError("Probabilities must sum to one")
    if probabilities[choice] < max(probabilities.values()):
        raise ValueError("Choice has a lower probability than another option")

    ranked = sorted(by_id, key=lambda option: (-probabilities[option], option != choice))
    return [replace(by_id[option], score=float(probabilities[option])) for option in ranked[:3]]


async def choose_templates(features: dict, templates: list[dict]) -> DecisionResult:
    """Ранжирует допущенные CRM шаблоны, при недоступности модели использует правила."""
    started = perf_counter()
    candidates = recommend(features, templates, top=5)
    fallback = candidates[:3]

    def finish(recommendations: list[Recommendation], source: DecisionSource, outcome: str,
               needs_review: bool = False) -> DecisionResult:
        duration_ms = round((perf_counter() - started) * 1000)
        _LOG.info("Template decision source=%s duration_ms=%d outcome=%s", source, duration_ms, outcome)
        return DecisionResult(recommendations, source, duration_ms, needs_review)

    if len(candidates) < 2:
        return finish(fallback, "rules", "few_candidates")
    if os.getenv("ILFA_DECISION_ENABLED", "").strip().lower() not in {"1", "true", "yes", "on"}:
        return finish(fallback, "rules", "disabled")
    if not _SLOT.acquire(blocking=False):
        return finish(fallback, "rules", "busy")

    try:
        url = os.getenv("ILFA_DECISION_URL", DECISION_URL)
        async with asyncio.timeout(DECISION_TIMEOUT):
            async with httpx.AsyncClient(timeout=DECISION_TIMEOUT, trust_env=False) as client:
                response = await client.post(url, json=_payload(features, candidates, templates))
                response.raise_for_status()
                ranked = _rank(response.json()["answers"]["template"], candidates)
    except (TimeoutError, httpx.TimeoutException):
        return finish(fallback, "rules", "timeout")
    except (httpx.HTTPError, httpx.InvalidURL):
        return finish(fallback, "rules", "unavailable")
    except (KeyError, TypeError, ValueError):
        return finish(fallback, "rules", "invalid")
    finally:
        _SLOT.release()

    if ranked is None:
        return finish([], "kev-4b", "review", needs_review=True)
    return finish(ranked, "kev-4b", "ranked")
