"""Сотрудники: администратор заводит, отключает и меняет пароль из интерфейса, без терминала."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..auth import ROLES, hash_password, require_admin
from ..db import AuthSession, User, get_session

router = APIRouter(dependencies=[Depends(require_admin)])
Role = Literal["admin", "manager"]


def staff_dict(u: User) -> dict:
    return {"id": u.id, "login": u.login, "name": u.name, "role": u.role,
            "role_title": ROLES.get(u.role, u.role), "active": u.active}


class UserIn(BaseModel):
    login: str = Field(min_length=2, max_length=64)
    name: str = Field(min_length=1, max_length=200)
    role: Role = "manager"
    password: str = Field(min_length=8, max_length=200)

    @field_validator("login")
    @classmethod
    def _login(cls, v: str) -> str:
        v = v.strip().lower()
        if len(v) < 2 or not v.replace("-", "").replace("_", "").replace(".", "").isalnum():
            raise ValueError("Логин: латинские буквы, цифры, точка, дефис или подчёркивание")
        return v


class UserPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    role: Role | None = None
    active: bool | None = None
    password: str | None = Field(default=None, min_length=8, max_length=200)


def _end_sessions(session: Session, user: User) -> None:
    session.execute(delete(AuthSession).where(AuthSession.user_id == user.id))


@router.get("/api/users")
def list_users(session: Session = Depends(get_session)):
    return [staff_dict(u) for u in session.scalars(select(User).order_by(User.active.desc(), User.name))]


@router.post("/api/users", status_code=201)
def create_user(body: UserIn, session: Session = Depends(get_session)):
    if session.scalar(select(User).where(User.login == body.login)):
        raise HTTPException(409, "Такой логин уже есть")
    u = User(login=body.login, name=body.name.strip(), role=body.role, password_hash=hash_password(body.password), active=True)
    session.add(u)
    session.commit()
    return staff_dict(u)


@router.patch("/api/users/{user_id}")
def update_user(user_id: int, body: UserPatch, session: Session = Depends(get_session),
                admin: User = Depends(require_admin)):
    u = session.get(User, user_id)
    if u is None:
        raise HTTPException(404, "Сотрудник не найден")
    if u.id == admin.id and (body.active is False or (body.role and body.role != "admin")):
        raise HTTPException(409, "Нельзя отключить себя или снять с себя роль администратора")
    if body.name is not None:
        u.name = body.name.strip()
    if body.role is not None:
        u.role = body.role
    if body.password is not None:
        u.password_hash = hash_password(body.password)
        _end_sessions(session, u)  # новый пароль — старые входы больше не действуют
    if body.active is not None:
        u.active = body.active
        if not body.active:
            _end_sessions(session, u)  # отключённый сотрудник сразу выходит на всех устройствах
    session.commit()
    return staff_dict(u)
