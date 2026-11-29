from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import telegram
from ..auth import current_user
from ..db import Communication, Patient, Template, User, Visit, get_session
from ..messages import context_for, render
from ..profiles import compute_profiles
from ..recommender import features_of, recommend
from ..segments import SEGMENTS
from .templates import template_dict

router = APIRouter()


def _patient(session: Session, patient_id: int) -> Patient:
    p = session.get(Patient, patient_id)
    if p is None:
        raise HTTPException(404, "Пациент не найден")
    return p


def _local_date(utc_naive: datetime) -> date:
    return utc_naive.replace(tzinfo=timezone.utc).astimezone().date()


def comm_dict(c: Communication, template_title: str | None, user_name: str | None = None) -> dict:
    return {
        "id": c.id, "patient_id": c.patient_id, "template_id": c.template_id, "template_title": template_title,
        "segment": c.segment, "segment_title": SEGMENTS[c.segment].title if c.segment in SEGMENTS else None,
        "channel": c.channel, "text": c.text, "status": c.status, "error": c.error, "created_at": c.created_at,
        "user_name": user_name,
    }


@router.get("/api/patients/{patient_id}/recommendations")
def recommendations(patient_id: int, session: Session = Depends(get_session)):
    patient = _patient(session, patient_id)
    profile = compute_profiles(session, [patient_id]).get(patient_id)
    if profile is None:
        return {"segments": [], "recommendations": []}
    templates = [template_dict(t) for t in session.scalars(select(Template).where(Template.active))]
    by_id = {t["id"]: t for t in templates}
    triggers = {t.code: t for t in profile.triggers}
    out = []
    for r in recommend(features_of(profile), templates):
        t = by_id[r.template_id]
        ctx = context_for(patient.first_name, patient.last_name, profile, triggers.get(t["segment"]))
        out.append({"template_id": t["id"], "title": t["title"], "segment": t["segment"],
                    "segment_title": SEGMENTS[t["segment"]].title, "score": r.score, "reason": r.reason,
                    "text": render(t["body"], ctx)})
    return {
        "segments": [{"code": t.code, "title": SEGMENTS[t.code].title, "reason": t.reason} for t in profile.triggers],
        "recommendations": out,
    }


class CommunicationIn(BaseModel):
    template_id: int | None = None
    segment: str | None = None
    channel: Literal["manual", "telegram"] = "manual"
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
    if body.channel == "manual" and not patient.phone:
        raise HTTPException(422, "Не указан телефон пациента — добавьте его в контактах")
    status, error = "sent", None
    if body.channel == "telegram":
        try:
            telegram.send(f"[Демо · {patient.last_name} {patient.first_name}]\n\n{body.text}")
        except telegram.TelegramError as e:
            status, error = "failed", str(e)
    c = Communication(patient_id=patient_id, template_id=body.template_id, segment=body.segment,
                      channel=body.channel, text=body.text, status=status, error=error, user_id=user.id)
    session.add(c)
    session.commit()
    session.refresh(c)
    return comm_dict(c, template.title if template else None, user.name)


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
                  "contacted": len(contacted),
                  "conversion": round(came_back / len(contacted), 3) if contacted else 0},
        "items": [comm_dict(c, title, user_name) | {"patient_name": f"{p.last_name} {p.first_name}",
                                                     "returned": returned(c)}
                  for c, p, title, user_name in rows],
    }
