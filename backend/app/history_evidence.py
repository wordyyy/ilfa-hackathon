"""Подтверждённые поводы и основания для сверки по истории визитов."""

from __future__ import annotations

import re
from calendar import monthrange
from collections.abc import Collection, Iterator
from dataclasses import dataclass
from datetime import date, timedelta
from itertools import groupby
from typing import Literal

from .catalog import classify, is_child_service, is_implant_install
from .segments import (
    MIN_DAYS_SINCE_VISIT,
    SEGMENTS,
    Evidence,
    History,
    ItemRec,
    Profile,
    Review,
    Trigger,
    VisitRec,
    VisitRef,
    orthodontic_cadence,
    review_key,
)

_RECOMMENDATION = re.compile(
    r"\b(?:рекоменд(?:ован[аоы]?|уем|овали|уется)|назнач(?:ен[аоы]?|или|ить)|"
    r"направить|необходим[оа]|требуется|показан[аоы]?|советуем)\b|\bрекомендаци[яи](?=\s*[:–—])"
)
_PLAN = re.compile(
    r"\b(?:план(?:а|у|ом|е)? лечени\w+|план(?:а|у|ом|е)? протезирован\w+|"
    r"следующ\w+ этап\w*|продолжени\w+ лечени\w+|"
    r"не закончен\w*|ждем заказ\w*|временн\w+ (?:конструкци\w+|коронк\w+|пломб\w+))\b"
)
_CONDITIONAL = re.compile(r"\b(?:если|возможно|при необходимости|под вопросом|обсудить|рекомендован[аоы]? ли)\b")
_FUTURE = re.compile(r"\b(?:будет|будут|планирует\w*|предстоит|на будущее)\b")
_APPOINTMENT = re.compile(r"\b(?:записан\w*|записал(?:ся|ась|ись)|записал[аи]?|запись|записать)\b")
_CANCELLED = re.compile(r"\b(?:отмен\w*|отказал(?:ся|ась|ись)|отказ от)\b")
_NOT_INDICATED = re.compile(r"\bне\s+(?:нужн\w*|требу\w*|рекоменд\w*|назнач\w*|показан\w*)\b")
_NEGATED = re.compile(
    r"\bне\s+(?:(?:был[аои]?|будет)\s+)?(?:выполн|рекоменд|назнач|провед|провод|провел|"
    r"сдела|заверш|нужн|требу|показан|отмен)"
)
_COMPLETED = re.compile(
    r"\b(?:выполнен\w*|проведен\w*|сделан\w*|завершен\w*|установлен\w*|закончен\w*|выполнили|провели|сделали)\b"
)
_GENERIC_OUTCOME = re.compile(r"\b(?:рекомендация|назначение|лечение|процедура)\b")
_UNPERFORMED_ITEM = re.compile(
    r"\b(?:этап\w*|временн\w*|консультаци\w*|подготовк\w*|отмен\w*|планир\w*|обучен\w*|"
    r"рекомендаци\w*|набор\w*|паста\w*|щетк\w*|ершик\w*|на дому|возврат|гигиеническ\w+\s+инструктаж\w*)\b"
)
_TOOTH = re.compile(r"\bзуб(?:а|е)?\s*(?:№\s*)?([1-8]\.?[1-8])\b|\b([1-8]\.?[1-8])\s+зуб(?:а|е)?\b")
_CROWN_FIXATION = r"\b(?:установ\w+|фиксац\w+)\s+(?:постоянн\w+\s+)?коронк\w*"
_CROWN_TOOTH = re.compile(
    rf"{_CROWN_FIXATION}\s+(?:№\s*)?([1-8][1-8])\b"
    r"(?![.]\d|\s*[,/–—-]\s*\d|\s*(?:₽|руб\b|рубл\w*\b|шт\b|ед(?:иниц\w*)?\b|"
    r"январ\w*|феврал\w*|март\w*|апрел\w*|ма[йяе]\b|июн\w*|июл\w*|"
    r"август\w*|сентябр\w*|октябр\w*|ноябр\w*|декабр\w*))"
)
_CLAUSE_BREAK = re.compile(r"[;\n!]+|(?<!\d)\.|\.(?!\d)")
_DATE = re.compile(r"(?<!\d)(?:\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})(?!\d)")
_RELATIVE_DATE = re.compile(
    r"\bчерез\s+(?:(\d{1,3})\s+)?(день|дн|дня|дней|недел\w*|нед|мес(?:яц\w*)?|год\w*|лет|полгода)\b"
)
_TIMING = re.compile(
    r"\b(?:через|в следующ\w+|срок\w*|в течени\w+|в \d{4} году|"
    r"в (?:начале |конце )?(?:январ\w*|феврал\w*|март\w*|апрел\w*|мае|мая|июн\w*|июл\w*|"
    r"август\w*|сентябр\w*|октябр\w*|ноябр\w*|декабр\w*))\b|\b\d{1,2}\.\d{1,2}\b"
)
_TIMING_UNCERTAIN = re.compile(r"\b(?:или|примерно|ориентировочн\w*|около|предварительн\w*)\b")
_ADDITIONAL_DURATION = re.compile(r"\b\d+\s+(?:д(?:н\w*|ень)|нед\w*|мес\w*|год\w*|лет)\b")


@dataclass(frozen=True)
class _Procedure:
    label: str
    category: str
    pattern: re.Pattern[str]
    tooth_specific: bool = False


_HYGIENE = _Procedure("профессиональная гигиена", "hygiene", re.compile(r"гигиен|чистк\w+ зубов"))
_IMPLANT_CONTROL = _Procedure("контроль имплантата", "diagnostics", re.compile(r"\bконтрол\w*"))
_CROWN = _Procedure("установка коронки", "prosthetics", re.compile(_CROWN_FIXATION), tooth_specific=True)
_PROCEDURES = (
    _HYGIENE,
    _Procedure("лечение кариеса", "therapy", re.compile(r"лечени\w+ кариес"), tooth_specific=True),
    _Procedure("лечение каналов", "therapy", re.compile(r"лечени\w+ (?:корневых )?канал|эндодонт"), tooth_specific=True),
    _Procedure("удаление зуба", "surgery", re.compile(r"удалени\w+ зуб|удалить зуб"), tooth_specific=True),
    _Procedure("установка имплантата", "implant", re.compile(r"установ\w+ (?:дентальн\w+ )?имплантат"), tooth_specific=True),
    _CROWN,
)


@dataclass(frozen=True)
class _Plan:
    source: VisitRec
    procedure: _Procedure | None = None
    tooth: str | None = None
    due_date: date | None = None
    review_reason: str | None = None


def _normalize(text: str) -> str:
    return text.casefold().replace("ё", "е")


def _clauses(visit: VisitRec) -> list[str]:
    return [part.strip() for part in _CLAUSE_BREAK.split(_normalize(visit.comment or "")) if part.strip()]


def _visit_ref(visit: VisitRec) -> VisitRef:
    return VisitRef(visit.number, visit.visit_date)


def _evidence(
    visit: VisitRec, item: ItemRec | None = None, related: tuple[VisitRec, ...] = (), due_date: date | None = None
) -> Evidence:
    return Evidence(
        visit.number, visit.visit_date, item.service if item else None, item.doctor if item else None,
        tuple(_visit_ref(v) for v in related), due_date,
    )


def _trigger(code: str, reason: str, evidence: Evidence, cutoff: date) -> Trigger:
    return Trigger(code, reason, (cutoff - evidence.visit_date).days, evidence)


def _tooth(text: str, procedure: _Procedure) -> str | None:
    teeth = {(a or b).replace(".", "") for a, b in _TOOTH.findall(text)}
    # A detached number can denote a date, price or quantity. Only accept it after this catalogue wording.
    if procedure == _CROWN:
        teeth.update(_CROWN_TOOTH.findall(text))
    return teeth.pop() if len(teeth) == 1 else None


def _date_after(base: date, count: int, unit: str) -> date:
    if unit.startswith(("д", "нед")):
        return base + timedelta(days=count * (7 if unit.startswith("нед") else 1))
    months_per_unit = 6 if unit == "полгода" else 1 if unit.startswith("мес") else 12
    months = months_per_unit * count
    year, month = divmod(base.year * 12 + base.month - 1 + months, 12)
    return date(year, month + 1, min(base.day, monthrange(year, month + 1)[1]))


def _due_date(text: str, base: date) -> tuple[date | None, bool]:
    text = _TOOTH.sub("", text)
    absolute = _DATE.findall(text)
    relative = _RELATIVE_DATE.findall(text)
    if not absolute and not relative:
        return None, bool(_TIMING.search(text))
    if _TIMING_UNCERTAIN.search(text) or _ADDITIONAL_DURATION.search(_RELATIVE_DATE.sub("", text)):
        return None, True
    try:
        dates = {date.fromisoformat("-".join(part.split(".")[::-1]) if "." in part else part) for part in absolute}
        dates.update(_date_after(base, int(count or 1), unit) for count, unit in relative)
    except (ValueError, OverflowError):
        return None, True
    if len(dates) != 1 or min(dates) < base:
        return None, True
    return dates.pop(), False


def _with_timing(clauses: list[str], index: int) -> str:
    text = clauses[index]
    if index + 1 < len(clauses):
        following = clauses[index + 1]
        if re.match(r"^(?:через\b|срок\b|примерно\b|ориентировочн\w*\b|\d)", following):
            return f"{text} {following}"
    return text


def _plans(visit: VisitRec) -> list[_Plan]:
    clauses = _clauses(visit)
    plans = []
    installed = any(is_implant_install(item.service) for item in visit.items)
    for index, clause in enumerate(clauses):
        if _NEGATED.search(clause) or _CANCELLED.search(clause):
            continue
        if _IMPLANT_CONTROL.pattern.search(clause) and (installed or "имплант" in clause):
            continue
        explicit = _RECOMMENDATION.search(clause)
        if not explicit and (_COMPLETED.search(clause) or not _PLAN.search(clause)):
            continue
        procedures = [procedure for procedure in _PROCEDURES if procedure.pattern.search(clause)]
        if not explicit or len(procedures) != 1 or _CONDITIONAL.search(clause) or "?" in clause:
            plans.append(_Plan(visit, review_reason="Уточните процедуру и назначение, упомянутые в комментарии"))
            continue
        if _COMPLETED.search(clause):
            plans.append(_Plan(visit, review_reason="Сверьте рекомендацию и отметку о выполнении в комментарии"))
            continue
        due, unclear_due = _due_date(_with_timing(clauses, index), visit.visit_date)
        review_reason = None
        if any(_APPOINTMENT.search(part) for part in clauses):
            review_reason = "В комментарии упомянута запись. Уточните её текущий статус"
        elif unclear_due:
            review_reason = "В комментарии указан неоднозначный срок рекомендации"
        procedure = procedures[0]
        for other in clauses:
            if other == clause or not (_CANCELLED.search(other) or _NEGATED.search(other) or _COMPLETED.search(other)):
                continue
            if procedure.pattern.search(other) or _GENERIC_OUTCOME.search(other) and not _named_procedure(other):
                review_reason = "Сверьте рекомендацию и отметку о выполнении или отмене в комментарии"
            elif _CANCELLED.search(other) and not (_named_procedure(other) or _APPOINTMENT.search(other)):
                review_reason = "Уточните, к какой рекомендации относится отметка об отмене"
        plans.append(_Plan(visit, procedure, _tooth(clause, procedure), due, review_reason))
    if not plans and any(_PLAN.search(_normalize(i.service)) for i in visit.items):
        plans.append(_Plan(visit, review_reason="В визите указана временная конструкция. Уточните следующий этап"))
    return [plan for plan in plans if plan.procedure is not None] or plans


def _same_procedure(text: str, procedure: _Procedure) -> bool:
    return bool(procedure.pattern.search(text)) and (procedure != _IMPLANT_CONTROL or "имплант" in text)


def _named_procedure(text: str) -> bool:
    return any(procedure.pattern.search(text) for procedure in _PROCEDURES) or _same_procedure(text, _IMPLANT_CONTROL)


def _followup(visit: VisitRec, plan: _Plan) -> Literal["closed", "review"] | None:
    procedure = plan.procedure
    if procedure is None:
        return None
    closed = False
    uncertain = False
    related = False
    for clause in _clauses(visit):
        exact = _same_procedure(clause, procedure)
        tooth = _tooth(clause, procedure)
        if plan.tooth and tooth and tooth != plan.tooth:
            continue
        same_target = exact and (not procedure.tooth_specific or plan.tooth is not None and tooth == plan.tooth)
        unspecified = not _named_procedure(clause) and _GENERIC_OUTCOME.search(clause)
        if _NEGATED.search(clause) and (exact or unspecified):
            uncertain = True
        elif _COMPLETED.search(clause) or _CANCELLED.search(clause):
            if same_target and not any(
                pattern.search(clause) for pattern in (_CONDITIONAL, _FUTURE, _APPOINTMENT, _RECOMMENDATION)
            ):
                closed = True
            elif exact or unspecified:
                uncertain = True
        elif _APPOINTMENT.search(clause) and (exact or not _named_procedure(clause)):
            uncertain = True
        elif exact and not _RECOMMENDATION.search(clause):
            related = True

    for item in visit.items:
        service = _normalize(item.service)
        exact = _same_procedure(service, procedure)
        tooth = _tooth(service, procedure)
        if plan.tooth and tooth and tooth != plan.tooth:
            continue
        same_target = exact and (not procedure.tooth_specific or plan.tooth is not None and tooth == plan.tooth)
        if same_target and item.qty > 0 and not _UNPERFORMED_ITEM.search(service):
            closed = True
        elif exact or (procedure == _IMPLANT_CONTROL and procedure.pattern.search(service)) or (
            procedure != _IMPLANT_CONTROL and classify(service) == procedure.category and not _named_procedure(service)
        ):
            related = True
    if uncertain:
        return "review"
    if closed:
        return "closed"
    return "review" if related else None


def _reconcile(history: History, plan: _Plan) -> tuple[bool, tuple[VisitRec, ...]]:
    related_visits = []
    continuation = (v for v in history.visits if v is not plan.source and v.visit_date >= plan.source.visit_date)
    for day, visits in groupby(continuation, key=lambda visit: visit.visit_date):
        outcomes = [(visit, _followup(visit, plan)) for visit in visits]
        if day > plan.source.visit_date and any(outcome == "closed" for _, outcome in outcomes) and not any(
            outcome == "review" for _, outcome in outcomes
        ):
            return True, ()
        related_visits.extend(visit for visit, outcome in outcomes if outcome is not None)
    return False, tuple(related_visits)


def _review_candidates(history: History, source: VisitRec) -> tuple[VisitRec, ...]:
    """Найти поздние визиты для ручной сверки нераспознанного назначения."""
    comment = _normalize(source.comment or "")
    named = {procedure for procedure in _PROCEDURES if procedure.pattern.search(comment)}
    categories = {procedure.category for procedure in named}
    if not categories:
        categories = {
            classify(_normalize(item.service)) for item in source.items
            if _PLAN.search(_normalize(item.service))
        } & {"prosthetics", "therapy"}
    if len(categories) != 1:
        return ()

    candidates: list[tuple[bool, VisitRec]] = []
    for visit in history.visits:
        if visit.visit_date <= source.visit_date:
            continue
        comment = _normalize(visit.comment or "")
        services = [_normalize(item.service) for item in visit.items if item.qty > 0]
        exact = any(procedure.pattern.search(text) for procedure in named for text in [comment, *services])
        same_category = any(
            classify(service) in categories and not _UNPERFORMED_ITEM.search(service) for service in services
        )
        if exact or same_category:
            candidates.append((exact, visit))
    candidates.sort(key=lambda candidate: (
        candidate[0], candidate[1].visit_date, candidate[1].number or 0
    ), reverse=True)
    return tuple(visit for _, visit in candidates[:3])


def _recommendation(
    history: History, cutoff: date, resolved_reviews: Collection[str] = frozenset(),
) -> Trigger | Review | None:
    """Первый незакрытый план от новых визитов к старым; снятые сверки пропускаются, поиск идёт дальше."""
    seen = set()
    for visit in reversed(history.visits):
        for plan in _plans(visit):
            if plan.procedure is not None:
                key = (plan.procedure, plan.tooth)
                if key in seen:
                    continue
                seen.add(key)
            minimum_age = 30 if len(history.visits) == 1 else MIN_DAYS_SINCE_VISIT
            if (cutoff - visit.visit_date).days < minimum_age or plan.due_date and plan.due_date > cutoff:
                continue
            resolved, related = _reconcile(history, plan)
            if resolved:
                continue
            evidence = _evidence(visit, related=related, due_date=plan.due_date)
            review = None
            if related:
                review = Review("Сверьте, относится ли последующий чек к этой рекомендации", evidence)
            elif plan.review_reason:
                if plan.procedure is None:
                    evidence = _evidence(visit, related=_review_candidates(history, visit), due_date=plan.due_date)
                review = Review(plan.review_reason, evidence)
            if review is not None:
                if _open(review, resolved_reviews):
                    return review
                continue
            if plan.procedure:
                return _trigger(
                    "unfinished", f"В комментарии дана рекомендация «{plan.procedure.label}». "
                    "В загруженной истории последующая услуга не найдена", evidence, cutoff,
                )
    return None


def _implant_control(history: History, installed: tuple[VisitRec, ItemRec], cutoff: date) -> Trigger | Review | None:
    source, item = installed
    plan = _Plan(source, _IMPLANT_CONTROL)
    resolved, related = _reconcile(history, plan)
    if resolved:
        return None
    due, unclear = None, False
    timing_source = None
    appointment = False
    for visit in history.visits:
        if visit.visit_date < source.visit_date:
            continue
        clauses = _clauses(visit)
        for index, clause in enumerate(clauses):
            if _IMPLANT_CONTROL.pattern.search(clause) and (visit is source or "имплант" in clause):
                date_found, unclear_clause = _due_date(_with_timing(clauses, index), visit.visit_date)
                if date_found or unclear_clause:
                    due, unclear, timing_source = date_found, unclear_clause, visit
                appointment |= bool(_APPOINTMENT.search(clause))

    if due and due > cutoff:
        return None
    if due is None and not (unclear or appointment or (cutoff - source.visit_date).days >= 180):
        return None
    if timing_source and timing_source is not source and timing_source not in related:
        related = (*related, timing_source)
    evidence = _evidence(source, item, related, due)
    if appointment:
        return Review("В комментарии упомянута запись на контроль. Уточните её текущий статус", evidence)
    if due is None:
        return Review("Уточните срок контроля после установки имплантата", evidence)
    if any(v is not timing_source for v in related):
        return Review("Сверьте, был ли контроль после установки имплантата", evidence)
    return _trigger("implant_control", "Установка имплантата и срок контроля указаны в истории визитов", evidence, cutoff)


def _identity_reviews(history: History) -> Iterator[Review]:
    for visit in reversed(history.visits):
        if visit.identity_review:
            yield Review("При повторном импорте визита изменились данные пациента. Сверьте принадлежность визита",
                         _evidence(visit))
    sexes: dict[str, VisitRec] = {}
    for visit in history.visits:  # первый визит каждого пола: новые визиты не меняют основание и снятую сверку
        if visit.sex in ("M", "F"):
            sexes.setdefault(visit.sex, visit)
    if len(sexes) == 2:
        first, second = sorted(sexes.values(), key=lambda visit: visit.visit_date)
        yield Review("В визитах указан разный пол. Сверьте принадлежность истории пациенту",
                     _evidence(first, related=(second,)))


def identity_review(history: History, resolved: Collection[str] = frozenset()) -> Review | None:
    """Несверённое сомнение в принадлежности истории пациенту."""
    return next((review for review in _identity_reviews(history) if _open(review, resolved)), None)


def _open(review: Review | None, resolved: Collection[str]) -> Review | None:
    """Сверка, которую сотрудник уже отметил «Сверено», больше не останавливает работу с пациентом."""
    return review if review is not None and review_key(review) not in resolved else None


def _hygiene_review(history: History, performed: VisitRec) -> Review | None:
    for visit in reversed(history.visits):
        if visit.visit_date <= performed.visit_date:
            break
        clauses = [clause for clause in _clauses(visit) if _HYGIENE.pattern.search(clause)]
        if any(_NOT_INDICATED.search(clause) or _CANCELLED.search(clause) for clause in clauses):
            return Review(
                "Поздний комментарий ставит под сомнение приглашение на гигиену. Уточните актуальность повода",
                _evidence(visit, related=(performed,)),
            )
        if any(_RECOMMENDATION.search(clause) and not _CONDITIONAL.search(clause) for clause in clauses):
            return None
    return None


def assess_history(history: History, profile: Profile, cutoff: date, resolved: Collection[str] = frozenset()) -> None:
    """resolved — отпечатки сверок, снятых сотрудником: расчёт идёт так, будто этих сверок нет."""
    profile.triggers = []
    profile.review = identity_review(history, resolved)
    if profile.review:
        return
    last = history.visits[-1]
    days = profile.days_since_last
    installed = next(
        ((visit, item) for visit in reversed(history.visits) for item in visit.items
         if item.qty > 0 and is_implant_install(item.service)), None,
    )
    unfinished = _recommendation(history, cutoff, resolved)
    implant = _implant_control(history, installed, cutoff) if installed else None
    if isinstance(implant, Review) and not _open(implant, resolved):
        implant = None
    if isinstance(unfinished, Review):
        profile.review = unfinished
    elif unfinished is None and isinstance(implant, Review):
        profile.review = implant

    triggers = [value for value in (unfinished, implant) if isinstance(value, Trigger)]
    if days < MIN_DAYS_SINCE_VISIT:
        return
    last_evidence = _evidence(last)
    cadence = orthodontic_cadence(history)
    if cadence is not None:
        last_ortho, interval = cadence
        since_ortho = (cutoff - last_ortho).days
        if interval is not None and since_ortho > max(45, 1.5 * interval):
            visit = next(
                visit for visit in reversed(history.visits)
                if visit.visit_date == last_ortho and any(classify(item.service) == "ortho" for item in visit.items)
            )
            triggers.append(_trigger(
                "ortho_missed", f"Обычный интервал между ортодонтическими визитами — {interval} дн. "
                f"С последнего такого визита прошло {since_ortho} дн.", _evidence(visit), cutoff,
            ))
    if profile.is_vip and days > 90:
        triggers.append(_trigger("vip_cooling", f"В топ-10% по LTV, с последнего визита прошло {days} дн.",
                                 last_evidence, cutoff))
    if profile.is_child and days > 120:
        visit, item = next(
            (visit, item) for visit in reversed(history.visits) for item in visit.items
            if is_child_service(item.service)
        )
        triggers.append(Trigger(
            "kids_checkup", "В истории есть детская услуга. С последнего визита прошло больше 120 дней.",
            days, _evidence(visit, item),
        ))
    hygiene = next(
        ((visit, item) for visit in reversed(history.visits) for item in visit.items
         if item.qty > 0 and _HYGIENE.pattern.search(_normalize(item.service))
         and not _UNPERFORMED_ITEM.search(_normalize(item.service))), None,
    )
    if hygiene and (cutoff - hygiene[0].visit_date).days > 180:
        triggers.append(_trigger("hygiene_due", "С последней профгигиены в истории прошло больше 180 дней",
                                 _evidence(*hygiene), cutoff))
    if hygiene and profile.categories <= {"hygiene", "diagnostics", "other"} and days > 60:
        triggers.append(Trigger(
            "hygiene_only", "В загруженной истории есть гигиена и нет услуг других лечебных направлений.",
            days, _evidence(*hygiene),
        ))
    if profile.visits == 1 and (days > 60 or days >= 30 and isinstance(unfinished, Trigger)):
        triggers.append(_trigger("one_time", "Один визит в загруженной истории", last_evidence, cutoff))
    if days > 180:
        triggers.append(_trigger("lapsed", f"С последнего визита в истории прошло {days} дн.", last_evidence, cutoff))
    profile.triggers = sorted(triggers, key=lambda trigger: -SEGMENTS[trigger.code].weight)
    if profile.review is None and hygiene and profile.segment in {"hygiene_due", "hygiene_only"}:
        profile.review = _open(_hygiene_review(history, hygiene[0]), resolved)
