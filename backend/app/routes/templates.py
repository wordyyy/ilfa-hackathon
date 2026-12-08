from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .. import messengers
from ..auth import require_admin
from ..db import Communication, Template, User, get_session
from ..messages import PLACEHOLDERS
from ..recommender import AUDIENCES, eligible_templates
from ..segments import SEGMENTS

router = APIRouter()


class TemplateIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    segment: str
    audience: str = "any"
    body: str = Field(min_length=1, max_length=4000)
    active: bool = True

    @field_validator("segment")
    @classmethod
    def _segment(cls, v: str) -> str:
        if v not in SEGMENTS:
            raise ValueError("Неизвестный сегмент")
        return v

    @field_validator("audience")
    @classmethod
    def _audience(cls, v: str) -> str:
        if v not in AUDIENCES:
            raise ValueError("Неизвестная аудитория")
        return v


def template_dict(t: Template) -> dict:
    return {"id": t.id, "code": t.code, "title": t.title, "segment": t.segment, "audience": t.audience,
            "body": t.body, "active": t.active}


def outreach_catalog(session: Session) -> list[dict]:
    return eligible_templates([
        template_dict(t) for t in session.scalars(select(Template).where(Template.active).order_by(Template.id))
    ])


@router.get("/api/meta")
def meta():
    return {
        "segments": [{"code": s.code, "title": s.title, "description": s.description} for s in SEGMENTS.values()],
        "audiences": [{"code": k, "title": v} for k, v in AUDIENCES.items()],
        "placeholders": [{"key": k, "title": v} for k, v in PLACEHOLDERS.items()],
        "channels": messengers.configured(),
    }


@router.get("/api/templates")
def list_templates(session: Session = Depends(get_session)):
    return [template_dict(t) for t in session.scalars(select(Template).order_by(Template.segment, Template.id))]


@router.post("/api/templates", status_code=201)
def create_template(body: TemplateIn, session: Session = Depends(get_session), _: User = Depends(require_admin)):
    t = Template(**body.model_dump())
    session.add(t)
    session.commit()
    return template_dict(t)


def _get(session: Session, template_id: int) -> Template:
    t = session.get(Template, template_id)
    if t is None:
        raise HTTPException(404, "Шаблон не найден")
    return t


@router.put("/api/templates/{template_id}")
def update_template(template_id: int, body: TemplateIn, session: Session = Depends(get_session),
                    _: User = Depends(require_admin)):
    t = _get(session, template_id)
    for k, v in body.model_dump().items():
        setattr(t, k, v)
    session.commit()
    return template_dict(t)


@router.delete("/api/templates/{template_id}", status_code=204)
def delete_template(template_id: int, session: Session = Depends(get_session), _: User = Depends(require_admin)):
    t = _get(session, template_id)
    session.execute(update(Communication).where(Communication.template_id == template_id).values(template_id=None))
    session.delete(t)
    session.commit()
    return Response(status_code=204)
