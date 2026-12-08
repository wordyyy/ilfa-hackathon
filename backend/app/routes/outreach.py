import logging
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import messengers
from ..auth import current_user
from ..clock import clinic_today, clinic_tz
from ..db import Communication, Patient, Task, Template, User, Visit, get_session
from ..messages import context_for, render
from ..profiles import begin_read_snapshot, compute_recommendation_profile, recommendation_date
from ..recommender import select_outreach
from ..segments import SEGMENTS, Evidence
from .templates import outreach_catalog

router = APIRouter()
_LOG = logging.getLogger("uvicorn.error.ilfa.outreach")


def _patient(session: Session, patient_id: int) -> Patient:
    p = session.get(Patient, patient_id)
    if p is None:
        raise HTTPException(404, "Пациент не найден")
    return p


BOT_CHANNELS = {"telegram", "telegram_demo", "max"}  # отправляет бот — такое сообщение не отменить
PHONE_CHANNELS = {"manual", "whatsapp", "telegram_link"}  # пишет администратор со своего телефона
DUPLICATE_WINDOW = timedelta(minutes=2)  # повторное нажатие той же отметки — не новая отправка
UNDO_WINDOW = timedelta(minutes=15)  # сколько времени можно отменить ошибочную отметку
OUTCOMES = {"no_answer": "не дозвонился", "callback": "перезвонить", "booked": "записался", "declined": "отказался"}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _local_date(utc_naive: datetime) -> date:
    return utc_naive.replace(tzinfo=timezone.utc).astimezone(clinic_tz()).date()  # день клиники, а не сервера


def comm_dict(c: Communication, template_title: str | None, user_name: str | None = None) -> dict:
    return {
        "id": c.id, "patient_id": c.patient_id, "template_id": c.template_id, "template_title": template_title,
        "segment": c.segment, "segment_title": SEGMENTS[c.segment].title if c.segment in SEGMENTS else None,
        "channel": c.channel, "text": c.text, "status": c.status, "error": c.error, "created_at": c.created_at,
        "user_name": user_name, "user_id": c.user_id, "outcome": c.outcome, "outcome_at": c.outcome_at,
    }


def _visit_evidence(evidence: Evidence | None) -> list[dict]:
    if evidence is None:
        return []
    primary = {
        "visit_number": str(evidence.visit_number) if evidence.visit_number is not None else None,
        "visit_date": evidence.visit_date,
        "service": evidence.service,
        "doctor": evidence.doctor,
        "due_date": evidence.due_date,
    }
    return [primary, *(
        {"visit_number": str(ref.visit_number) if ref.visit_number is not None else None, "visit_date": ref.visit_date}
        for ref in evidence.related_visits
    )]


@router.get("/api/patients/{patient_id}/recommendations")
def recommendations(
    patient_id: int, response: Response, as_of: date | None = None, session: Session = Depends(get_session),
):
    begin_read_snapshot(session)
    patient = _patient(session, patient_id)
    cutoff = as_of or recommendation_date()
    profile = compute_recommendation_profile(session, patient_id, cutoff)
    response.headers["Cache-Control"] = "no-store"
    result = {
        "status": "no_outreach", "primary_segment": None, "review_reason": None, "review_evidence": [],
        "segments": [], "recommendations": [],
        "as_of": cutoff, "decision_source": "rules", "decision_duration_ms": 0,
    }
    if profile is None:
        _LOG.info("recommendation_view status=no_outreach")
        return result
    result["segments"] = [
        {"code": t.code, "title": SEGMENTS[t.code].title, "reason": t.reason,
         "evidence": _visit_evidence(t.evidence), "sources": t.sources}
        for t in profile.all_triggers
    ]
    templates = outreach_catalog(session) if profile.segment and profile.review is None else []
    choice = select_outreach(profile, templates)
    result.update(status=choice.status, primary_segment=choice.primary_segment)
    if profile.review is not None:
        _LOG.info("recommendation_view status=needs_review source=rules")
        return result | {
            "review_reason": profile.review.reason,
            "review_evidence": _visit_evidence(profile.review.evidence),
        }

    by_id = {t["id"]: t for t in templates}

    triggers = {t.code: t for t in profile.triggers}
    for r in choice.recommendations:
        t = by_id[r.template_id]
        ctx = context_for(patient.first_name, patient.last_name, profile, triggers[t["segment"]])
        result["recommendations"].append({
            "template_id": t["id"], "title": t["title"], "segment": t["segment"],
            "segment_title": SEGMENTS[t["segment"]].title, "score": r.score, "reason": r.reason,
            "text": render(t["body"], ctx),
        })
    _LOG.info("recommendation_view status=%s source=rules templates=%d", choice.status, len(choice.recommendations))
    return result


class CommunicationIn(BaseModel):
    template_id: int | None = None
    segment: str | None = None
    channel: Literal["manual", "whatsapp", "telegram_link", "telegram", "max"] = "manual"
    text: str = Field(min_length=1, max_length=4000)

    @field_validator("text")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Пустое сообщение")
        return v.strip()


@router.post("/api/patients/{patient_id}/communications", status_code=201)
def create_communication(patient_id: int, body: CommunicationIn, session: Session = Depends(get_session),
                         user: User = Depends(current_user)):
    patient = _patient(session, patient_id)
    template = session.get(Template, body.template_id) if body.template_id else None
    if body.template_id and template is None:
        raise HTTPException(404, "Шаблон не найден")
    if not patient.marketing_consent:
        raise HTTPException(422, "Нет согласия пациента на сообщения — отметьте его в контактах")
    if body.channel in PHONE_CHANNELS and not patient.phone:
        raise HTTPException(422, "Не указан телефон пациента — добавьте его в контактах")
    # отправка в Telegram без подключённого бота записывается как telegram_demo — это тот же повтор
    same_channels = {"telegram", "telegram_demo"} if body.channel == "telegram" else {body.channel}
    same = session.scalar(select(Communication).where(
        Communication.patient_id == patient_id, Communication.user_id == user.id,
        Communication.channel.in_(same_channels), Communication.status == "sent", Communication.text == body.text,
        Communication.created_at >= _utcnow() - DUPLICATE_WINDOW).order_by(Communication.id.desc()))
    if same is not None:  # двойной клик или повторное нажатие — второй раз не отправляем
        return comm_dict(same, template.title if template else None, user.name) | {"duplicate": True}
    status, error, channel = "sent", None, body.channel
    if body.channel in BOT_CHANNELS:
        try:
            channel = messengers.deliver(body.channel, patient, body.text)
        except messengers.MessengerError as e:
            status, error = "failed", str(e)
    c = Communication(patient_id=patient_id, template_id=body.template_id, segment=body.segment,
                      channel=channel, text=body.text, status=status, error=error, user_id=user.id)
    session.add(c)
    session.commit()
    session.refresh(c)
    _LOG.info("communication_recorded channel=%s status=%s", channel, c.status)
    return comm_dict(c, template.title if template else None, user.name) | {"duplicate": False}


def _communication(session: Session, comm_id: int) -> Communication:
    c = session.get(Communication, comm_id)
    if c is None:
        raise HTTPException(404, "Запись не найдена")
    return c


@router.delete("/api/communications/{comm_id}", status_code=204)
def undo_communication(comm_id: int, session: Session = Depends(get_session), user: User = Depends(current_user)):
    """Отмена ошибочной отметки: свою — в течение 15 минут, администратор — любую в тот же срок."""
    c = _communication(session, comm_id)
    if c.user_id != user.id and user.role != "admin":
        raise HTTPException(403, "Отменить можно только свою отметку")
    if c.created_at < _utcnow() - UNDO_WINDOW:
        raise HTTPException(409, "Отметку можно отменить только в первые 15 минут")
    if c.channel in BOT_CHANNELS and c.status == "sent":
        raise HTTPException(409, "Сообщение уже ушло пациенту — его нельзя отменить")
    _drop_auto_task(session, c)
    session.delete(c)
    session.commit()
    return Response(status_code=204)


def _drop_auto_task(session: Session, c: Communication) -> None:
    """Убирает невыполненную задачу, которую поставил прежний итог этой отметки."""
    task = session.get(Task, c.task_id) if c.task_id else None
    if task is not None and not task.done:
        session.delete(task)
    c.task_id = None


class OutcomeIn(BaseModel):
    outcome: Literal["no_answer", "callback", "booked", "declined"]
    callback_date: date | None = None

    @model_validator(mode="after")
    def _callback_has_date(self):
        if self.outcome == "callback" and self.callback_date is None:
            raise ValueError("Укажите, когда перезвонить")
        if self.callback_date is not None and self.callback_date < clinic_today():
            raise ValueError("Дата звонка уже прошла")
        return self


@router.put("/api/communications/{comm_id}/outcome")
def set_outcome(comm_id: int, body: OutcomeIn, session: Session = Depends(get_session), user: User = Depends(current_user)):
    """Итог контакта. «Не дозвонился» и «перезвонить» сами ставят задачу — пациент вернётся менеджеру в нужный день."""
    c = _communication(session, comm_id)
    if c.status != "sent":
        raise HTTPException(409, "Итог ставится только у отправленного сообщения")
    _drop_auto_task(session, c)  # передумали — прежняя автозадача не должна висеть
    c.outcome, c.outcome_at = body.outcome, _utcnow()
    task = None
    if body.outcome == "no_answer":
        task = Task(patient_id=c.patient_id, user_id=user.id, title="Перезвонить: не дозвонились",
                    due_date=clinic_today() + timedelta(days=1))
    elif body.outcome == "callback":
        task = Task(patient_id=c.patient_id, user_id=user.id, title="Перезвонить", due_date=body.callback_date)
    if task is not None:
        session.add(task)
        session.flush()
        c.task_id = task.id
    session.commit()
    template = session.get(Template, c.template_id) if c.template_id else None
    author = session.get(User, c.user_id) if c.user_id else None
    return comm_dict(c, template.title if template else None, author.name if author else None)


@router.get("/api/patients/{patient_id}/communications")
def patient_communications(patient_id: int, session: Session = Depends(get_session)):
    _patient(session, patient_id)
    rows = session.execute(
        select(Communication, Template.title, User.name)
        .outerjoin(Template, Template.id == Communication.template_id)
        .outerjoin(User, User.id == Communication.user_id)
        .where(Communication.patient_id == patient_id)
        .order_by(Communication.created_at.desc(), Communication.id.desc())).all()
    return [comm_dict(c, title, user_name) for c, title, user_name in rows]


@router.get("/api/communications")
def journal(limit: int = Query(50, le=200), offset: int = 0, session: Session = Depends(get_session)):
    last_visit = dict(session.execute(
        select(Visit.patient_id, func.max(Visit.visit_date)).group_by(Visit.patient_id)).all())

    def returned(c: Communication) -> bool:
        """Вернулся — есть визит строго после дня сообщения (created_at хранится в UTC)."""
        lv = last_visit.get(c.patient_id)
        return c.status == "sent" and lv is not None and lv > _local_date(c.created_at)

    every = session.scalars(select(Communication)).all()
    sent = [c for c in every if c.status == "sent"]
    contacted = {c.patient_id for c in sent}
    came_back = len({c.patient_id for c in sent if returned(c)})
    rows = session.execute(
        select(Communication, Patient, Template.title, User.name)
        .join(Patient, Patient.id == Communication.patient_id)
        .outerjoin(Template, Template.id == Communication.template_id)
        .outerjoin(User, User.id == Communication.user_id)
        .order_by(Communication.created_at.desc(), Communication.id.desc()).limit(limit).offset(offset)).all()
    return {
        "total": len(every),
        "stats": {"sent": len(sent), "failed": len(every) - len(sent), "returned": came_back,
                  "booked": len({c.patient_id for c in sent if c.outcome == "booked"}),
                  "contacted": len(contacted),
                  "conversion": round(came_back / len(contacted), 3) if contacted else 0},
        "items": [comm_dict(c, title, user_name) | {"patient_name": f"{p.last_name} {p.first_name}",
                                                     "returned": returned(c)}
                  for c, p, title, user_name in rows],
    }
