"""Подбор шаблона сообщения под пациента.

КОНТРАКТ ДЛЯ МОДЕЛИ. Аналитики заменяют тело `recommend` своей моделью,
сигнатура и формат ответа не меняются — API и интерфейс трогать не нужно.
  features  — dict из `features_of(profile)`
  templates — активные шаблоны: {"id", "segment", "audience", "title", "body", ...}
  ответ     — список Recommendation, лучшие первыми
"""

from __future__ import annotations

from dataclasses import dataclass

from .segments import Profile

AUDIENCES = {"any": "Все", "adult": "Взрослые", "child": "Дети", "female": "Женщины", "male": "Мужчины",
             "vip": "Ценные пациенты"}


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


def recommend(features: dict, templates: list[dict], top: int = 3) -> list[Recommendation]:
    """Правила-заглушка: шаблон повода с большим весом выше, адресный шаблон выше общего."""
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
