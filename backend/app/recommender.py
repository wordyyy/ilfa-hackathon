"""Проверка применимости и ранжирование шаблонов по правилам."""

from __future__ import annotations

import re
from dataclasses import dataclass

from .segments import Profile

AUDIENCES = {"any": "Все", "adult": "Взрослые", "child": "Дети", "female": "Женщины", "male": "Мужчины",
             "vip": "Ценные пациенты"}

_UNVERIFIED_CLAIMS = re.compile(
    r"\b(?:вы\s+(?:уже\s+)?(?:записан[ыа]?|записал(?:ись|ась|ся)|пропустили)|"
    r"(?:ваша|вашу|вашей)\s+(?:запись|записи)|"
    r"у\s+вас\s+(?:уже\s+)?(?:запланирова\w*|назначен\w*)|"
    r"(?:запись|при[её]м|визит|осмотр)\s+(?:уже\s+)?(?:подтвержд[её]н\w*|назначен\w*|запланирован\w*)|"
    r"мы\s+(?:уже\s+)?(?:вас\s+)?записали|мы\s+начали\s+лечение\s+и\s+договорились|"
    r"мы\s+остановились\s+на\s+середине\s+лечения|за\s+вами\s+закрепл[её]н|"
    r"для\s+вас\s*[—–-]?\s*приоритетная\s+запись|"
    r"(?:ваш|ваша)\s+(?:реб[её]нок|дочь|сын)|вам\s+исполнил(?:ось|ся))\b|\{\s*врач\s*\}",
    re.IGNORECASE,
)


@dataclass
class Recommendation:
    template_id: int
    score: float
    reason: str


def features_of(p: Profile) -> dict:
    return {
        "patient_id": p.patient_id, "sex": p.sex, "is_child": p.is_child, "is_vip": p.is_vip,
        "visits": p.visits, "ltv": p.ltv, "days_since_last": p.days_since_last,
        "rfm": p.rfm,  # сегмент по поведению: loyal, growing, new, cooling, episodic, lost, casual
        "categories": sorted(p.categories),
        "segments": [t.code for t in p.triggers],
        "reasons": {t.code: t.reason for t in p.triggers},
    }


def _audience_fits(audience: str, f: dict) -> bool:
    adult = not f["is_child"]
    return {
        "any": True, "adult": adult, "child": f["is_child"], "vip": f["is_vip"],
        "female": adult and f["sex"] == "F", "male": adult and f["sex"] == "M",
    }.get(audience, False)


def eligible_templates(templates: list[dict]) -> list[dict]:
    """Убирает шаблоны, которым нужны сведения о возрасте, будущей записи или назначенном враче."""
    return [
        t for t in templates
        if t["audience"] not in {"adult", "child"}
        and not _UNVERIFIED_CLAIMS.search(f'{t["title"]} {t["body"]}')
    ]


def recommend(features: dict, templates: list[dict], top: int = 3) -> list[Recommendation]:
    """Шаблон повода с большим весом выше, адресный шаблон выше общего."""
    segments = features["segments"]
    scored = []
    for t in templates:
        if t["segment"] not in segments or not _audience_fits(t["audience"], features):
            continue
        rank = segments.index(t["segment"])
        score = (1.0 - 0.15 * rank) * (0.9 if t["audience"] == "any" else 1.0)
        scored.append(Recommendation(t["id"], round(score, 2), features["reasons"][t["segment"]]))
    scored.sort(key=lambda r: -r.score)
    return scored[:top]
