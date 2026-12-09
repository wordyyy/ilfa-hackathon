"""Сегменты возврата: по истории визитов находим поводы связаться с пациентом."""

from __future__ import annotations

import hashlib
import re
from collections import Counter
from dataclasses import dataclass, field, replace
from datetime import date
from statistics import median

from .catalog import classify, is_child_service, is_implant_install
from .rfm import rfm_code


@dataclass(frozen=True)
class Segment:
    code: str
    title: str
    weight: int
    description: str
    conversion: float  # допущение: доля вернувшихся после контакта (для расчёта экономики)


SEGMENTS: dict[str, Segment] = {s.code: s for s in [
    Segment("unfinished", "Незавершённое лечение", 100, "Лечение начато или план озвучен, но пациент не вернулся", 0.30),
    Segment("implant_control", "Контроль после имплантации", 90, "Полгода и больше после импланта, гигиены после не было", 0.35),
    Segment("ortho_missed", "Пропуск ортодонтической коррекции", 85, "Пациент с брекетами пропустил плановую коррекцию", 0.40),
    Segment("vip_cooling", "Ценный пациент остывает", 80, "Топ-10% по LTV, не был больше 3 месяцев", 0.30),
    Segment("kids_checkup", "Детский профосмотр", 65, "Ребёнок не был на осмотре больше 4 месяцев", 0.30),
    Segment("hygiene_due", "Пора на гигиену", 55, "С последней профгигиены прошло больше полугода", 0.25),
    Segment("hygiene_only", "Только гигиена", 50, "Был только на гигиене и осмотрах — предложить проверку на кариес", 0.15),
    Segment("one_time", "Пришёл один раз", 40, "Один визит и больше двух месяцев тишины", 0.10),
    Segment("lapsed", "Давно не был", 30, "Больше полугода без визитов", 0.08),
]}

MIN_DAYS_SINCE_VISIT = 21  # был недавно — не беспокоим
_UNFINISHED_COMMENT = re.compile(r"\bплан(?!ов|ир)|этап|жд[её]м заказ|продолжени|следующ|не законч|временн")
_TEMPORARY = re.compile(r"временн")
_ORTHO_DONE = re.compile(r"снятие брекет")
_SIMPLE_CATEGORIES = {"hygiene", "diagnostics", "other"}


@dataclass
class ItemRec:
    service: str
    doctor: str | None
    amount: float
    qty: float = 1
    price: float = 0


@dataclass
class VisitRec:
    visit_date: date
    comment: str | None
    items: list[ItemRec] = field(default_factory=list)
    sex: str | None = None  # пол из карточки визита
    number: int | None = None
    identity_review: str | None = None


@dataclass
class History:
    patient_id: int
    sex: str | None
    visits: list[VisitRec]  # по возрастанию даты


@dataclass(frozen=True)
class VisitRef:
    visit_number: int | None
    visit_date: date


@dataclass(frozen=True)
class Evidence(VisitRef):
    service: str | None = None
    doctor: str | None = None
    related_visits: tuple[VisitRef, ...] = ()
    due_date: date | None = None


@dataclass(frozen=True)
class Review:
    reason: str
    evidence: Evidence


def review_key(review: Review) -> str:
    """Отпечаток сверки: та же причина по тем же визитам. Другая причина или другие визиты — новая сверка."""
    visits = (review.evidence, *review.evidence.related_visits)
    refs = ";".join(f"{v.visit_number or ''}@{v.visit_date.isoformat()}" for v in visits)
    return hashlib.sha256(f"{review.reason}|{refs}".encode()).hexdigest()[:32]


@dataclass
class Trigger:
    code: str
    reason: str
    days: int  # дней от события-повода — для подстановки {давность}
    evidence: Evidence | None = None
    sources: tuple[str, ...] = ("rules",)


@dataclass
class Profile:
    patient_id: int
    sex: str | None
    visits: int
    paid_visits: int
    ltv: float
    first_visit: date
    last_visit: date
    days_since_last: int
    categories: set[str]
    is_child: bool
    is_vip: bool
    main_doctor: str | None
    key_service: str | None
    triggers: list[Trigger] = field(default_factory=list)
    review: Review | None = None
    comment_trigger: Trigger | None = None

    @property
    def all_triggers(self) -> list[Trigger]:
        comment = self.comment_trigger
        if comment is None:
            return self.triggers
        if any(trigger.code == comment.code for trigger in self.triggers):
            return [
                replace(trigger, sources=("rules", "kev-4b")) if trigger.code == comment.code else trigger
                for trigger in self.triggers
            ]
        return [*self.triggers, comment]

    @property
    def segment(self) -> str | None:
        return self.triggers[0].code if self.triggers else None

    @property
    def rfm(self) -> str:
        """Сегмент по поведению (давность × частота) — см. rfm.py."""
        return rfm_code(self.days_since_last, self.visits)

    @property
    def priority(self) -> float:
        if not self.triggers:
            return 0.0
        return SEGMENTS[self.triggers[0].code].weight + min(15.0, self.ltv / 20_000)


def _fmt(d: date) -> str:
    return d.strftime("%d.%m.%y")


def _short(text: str, limit: int = 80) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _visit_dates(h: History, category: str) -> list[date]:
    return [v.visit_date for v in h.visits if any(classify(i.service) == category for i in v.items)]


def orthodontic_cadence(history: History) -> tuple[date, int | None] | None:
    visits = _visit_dates(history, "ortho")
    finished = any(
        _ORTHO_DONE.search((visit.comment or "").lower())
        or any(_ORTHO_DONE.search(item.service.lower()) for item in visit.items)
        for visit in history.visits
    )
    if len(visits) < 2 or finished:
        return None
    gaps = [(later - earlier).days for earlier, later in zip(visits, visits[1:]) if later > earlier]
    return visits[-1], int(median(gaps)) if gaps else None


def build_profile(h: History, as_of: date, vip_threshold: float, *, include_triggers: bool = True) -> Profile:
    visits = h.visits
    items = [i for v in visits for i in v.items]
    ltv = sum(i.amount for i in items)
    doctors = Counter(i.doctor for i in items if i.doctor)
    paid = [v for v in visits if v.items]
    profile = Profile(
        patient_id=h.patient_id,
        sex=h.sex,
        visits=len(visits),
        paid_visits=len(paid),
        ltv=ltv,
        first_visit=visits[0].visit_date,
        last_visit=visits[-1].visit_date,
        days_since_last=(as_of - visits[-1].visit_date).days,
        categories={classify(i.service) for i in items},
        is_child=any(is_child_service(i.service) for i in items),
        is_vip=ltv > 0 and ltv >= vip_threshold,
        main_doctor=doctors.most_common(1)[0][0] if doctors else None,
        key_service=max(paid[-1].items, key=lambda i: i.amount).service if paid else None,
    )
    if include_triggers and profile.days_since_last >= MIN_DAYS_SINCE_VISIT:
        profile.triggers = sorted(_triggers(h, profile, as_of), key=lambda t: -SEGMENTS[t.code].weight)
    return profile


def _triggers(h: History, p: Profile, as_of: date) -> list[Trigger]:
    last, days, out = h.visits[-1], p.days_since_last, []

    comment = last.comment or ""
    if _UNFINISHED_COMMENT.search(comment.lower()):
        out.append(Trigger("unfinished", f"в последний визит {_fmt(last.visit_date)}: «{_short(comment)}»", days))
    elif any(_TEMPORARY.search(i.service.lower()) for i in last.items):
        out.append(Trigger("unfinished", f"{_fmt(last.visit_date)} поставлена временная конструкция, "
                                         "завершающего визита не было", days))

    installs = [v.visit_date for v in h.visits if any(is_implant_install(i.service) for i in v.items)]
    if installs:
        installed = installs[-1]
        hygiene_after = any(d > installed for d in _visit_dates(h, "hygiene"))
        since = (as_of - installed).days
        if since >= 180 and not hygiene_after:
            out.append(Trigger("implant_control", f"имплантат установлен {_fmt(installed)}, профгигиены после не было",
                               since))

    cadence = orthodontic_cadence(h)
    if cadence is not None:
        last_ortho, observed_interval = cadence
        typical = observed_interval or 30
        since = (as_of - last_ortho).days
        if since > max(45, 1.5 * typical):
            out.append(Trigger("ortho_missed", f"обычно приходил на коррекцию раз в {typical} дн., "
                                               f"с последней прошло {since} дн.", since))

    if p.is_vip and days > 90:
        ltv = f"{p.ltv:,.0f}".replace(",", " ")
        out.append(Trigger("vip_cooling", f"LTV {ltv} ₽ — в топ-10%, не был {days} дн.", days))

    if p.is_child and days > 120:
        out.append(Trigger("kids_checkup", f"детям нужен осмотр раз в 3–6 месяцев, прошло {days} дн.", days))

    hygiene = _visit_dates(h, "hygiene")
    if hygiene and (as_of - hygiene[-1]).days > 180:
        out.append(Trigger("hygiene_due", f"последняя профгигиена {_fmt(hygiene[-1])}, рекомендуем раз в полгода",
                           (as_of - hygiene[-1]).days))

    if "hygiene" in p.categories and p.categories <= _SIMPLE_CATEGORIES and days > 60:
        out.append(Trigger("hygiene_only", "были только гигиена и осмотры — стоит проверить зубы на кариес", days))

    if p.visits == 1 and days > 60:
        out.append(Trigger("one_time", f"единственный визит {_fmt(last.visit_date)}", days))

    if days > 180:
        out.append(Trigger("lapsed", f"последний визит {_fmt(last.visit_date)}, {days} дн. назад", days))
    return out
