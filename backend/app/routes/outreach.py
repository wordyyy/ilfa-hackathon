import logging
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..auth import current_user
from ..clock import clinic_today, local_date
from ..db import CommentSegmentation, Communication, Patient, ReviewResolution, Task, Template, User, Visit, get_session
from ..messages import context_for, render
from ..profiles import begin_read_snapshot, compute_recommendation_profile, recommendation_date
from ..recommender import select_outreach
from ..segments import SEGMENTS, Evidence, review_key
from .templates import outreach_catalog

router = APIRouter()
_LOG = logging.getLogger("uvicorn.error.ilfa.outreach")


def _patient(session: Session, patient_id: int) -> Patient:
    p = session.get(Patient, patient_id)
    if p is None:
        raise HTTPException(404, "Пациент не найден")
    return p


DUPLICATE_WINDOW = timedelta(minutes=2)  # повторное нажатие той же отметки — не новая отправка
UNDO_WINDOW = timedelta(minutes=15)  # сколько времени можно отменить ошибочную отметку
OUTCOMES = {"no_answer": "не дозвонился", "callback": "перезвонить", "booked": "записался", "declined": "отказался"}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


_local_date = local_date  # день клиники, а не сервера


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


def _last_resolution(session: Session, patient_id: int) -> dict | None:
    """Кто и когда последним снял сверку у пациента — видно в карточке."""
    row = session.execute(
        select(ReviewResolution.reason, ReviewResolution.created_at, User.name)
        .outerjoin(User, User.id == ReviewResolution.user_id)
        .where(ReviewResolution.patient_id == patient_id)
        .order_by(ReviewResolution.created_at.desc(), ReviewResolution.id.desc()).limit(1)
    ).first()
    return None if row is None else {"reason": row.reason, "created_at": row.created_at, "user_name": row.name}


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
        "segments": [], "recommendations": [], "review_key": None,
        "last_resolution": _last_resolution(session, patient_id),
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
            "review_key": review_key(profile.review),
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


class ReviewResolveIn(BaseModel):
    key: str = Field(min_length=1, max_length=64)  # отпечаток сверки из карточки — снимается ровно то, что видел сотрудник


@router.post("/api/patients/{patient_id}/review/resolve")
def resolve_review(patient_id: int, body: ReviewResolveIn, session: Session = Depends(get_session),
                   user: User = Depends(current_user)):
    """«Сверено»: визиты проверены в программе клиники, пациент возвращается в работу по остальной истории."""
    _patient(session, patient_id)
    profile = compute_recommendation_profile(session, patient_id, recommendation_date())
    review = profile.review if profile else None
    if review is None or review_key(review) != body.key:
        raise HTTPException(409, "Сверка в карточке уже изменилась. Обновите страницу и проверьте визиты ещё раз")
    session.add(ReviewResolution(patient_id=patient_id, key=body.key, reason=review.reason, user_id=user.id))
    job = session.get(CommentSegmentation, patient_id)
    if job is not None:  # Kev‑4B пропускал историю с сомнением — после сверки разбирает комментарий заново
        job.revision, job.checked_through, job.segment, job.next_attempt_at = uuid4().hex, None, None, _utcnow()
    try:
        session.commit()
    except IntegrityError:  # двойное нажатие: эту сверку уже сняли
        session.rollback()
    _LOG.info("review_resolved")
    return {"ok": True}


class CommunicationIn(BaseModel):
    template_id: int | None = None
    segment: str | None = None
    # все каналы — сообщение пишет менеджер со своего аккаунта, CRM открывает чат и отмечает отправку
    channel: Literal["manual", "whatsapp", "telegram_link", "max_link"] = "manual"
    text: str = Field(min_length=1, max_length=4000)

    @field_validator("text")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Пустое сообщение")
        return v.strip()

    @field_validator("segment")
    @classmethod
    def _known_segment(cls, v: str | None) -> str | None:
        # своё сообщение без шаблона несёт повод из карточки — по нему контакт учитывается в «Результатах»
        if v is not None and v not in SEGMENTS:
            raise ValueError("Неизвестный повод")
        return v


@router.post("/api/patients/{patient_id}/communications", status_code=201)
def create_communication(patient_id: int, body: CommunicationIn, session: Session = Depends(get_session),
                         user: User = Depends(current_user)):
    patient = _patient(session, patient_id)
    template = session.get(Template, body.template_id) if body.template_id else None
    if body.template_id and template is None:
        raise HTTPException(404, "Шаблон не найден")
    if not patient.marketing_consent:
        raise HTTPException(422, "Нет согласия пациента на сообщения — отметьте его в контактах")
    if not patient.phone:
        raise HTTPException(422, "Не указан телефон пациента — добавьте его в контактах")
    same = session.scalar(select(Communication).where(
        Communication.patient_id == patient_id, Communication.user_id == user.id,
        Communication.channel == body.channel, Communication.status == "sent", Communication.text == body.text,
        Communication.created_at >= _utcnow() - DUPLICATE_WINDOW).order_by(Communication.id.desc()))
    if same is not None:  # двойной клик или повторное нажатие — возвращаем уже записанную отметку
        return comm_dict(same, template.title if template else None, user.name) | {"duplicate": True}
    c = Communication(patient_id=patient_id, template_id=body.template_id, segment=body.segment,
                      channel=body.channel, text=body.text, status="sent", user_id=user.id)
    session.add(c)
    session.commit()
    session.refresh(c)
    _LOG.info("communication_recorded channel=%s", c.channel)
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
