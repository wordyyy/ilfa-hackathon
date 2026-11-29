"""Вход сотрудников: пароли (PBKDF2), сессии в БД, httpOnly-cookie."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, Request
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .db import AuthSession, User, get_session

SESSION_COOKIE = "ilfa_session"
SESSION_DAYS = 14
ROLES = {"admin": "Администратор", "manager": "Менеджер"}
_ITERATIONS = 200_000


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _ITERATIONS)
    return f"pbkdf2${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, salt, digest = stored.split("$")
        check = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), _ITERATIONS)
    except ValueError:
        return False
    return hmac.compare_digest(check.hex(), digest)


# для несуществующего логина проверяем пароль против этого хэша — время ответа не выдаёт, есть ли такой логин
DUMMY_HASH = hash_password(secrets.token_hex(16))


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def create_session(session: Session, user: User) -> str:
    session.execute(delete(AuthSession).where(AuthSession.expires_at <= utcnow()))  # чистим истёкшие
    token = secrets.token_urlsafe(32)
    session.add(AuthSession(token=token, user_id=user.id, expires_at=utcnow() + timedelta(days=SESSION_DAYS)))
    session.commit()
    return token


def current_user(request: Request, session: Session = Depends(get_session)) -> User:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        row = session.get(AuthSession, token)
        if row is not None and row.expires_at > utcnow():
            user = session.get(User, row.user_id)
            if user is not None and user.active:
                return user
    raise HTTPException(401, "Нужно войти в систему")


def require_admin(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "Доступно только администратору")
    return user


def upsert_user(session: Session, login: str, name: str, role: str, password: str) -> User:
    if role not in ROLES:
        raise ValueError(f"Неизвестная роль: {role}")
    login = login.strip().lower()
    user = session.scalar(select(User).where(User.login == login)) or User(login=login)
    user.name, user.role, user.password_hash, user.active = name, role, hash_password(password), True
    session.add(user)
    session.flush()
    session.execute(delete(AuthSession).where(AuthSession.user_id == user.id))  # смена пароля завершает все сессии
    session.commit()
    return user


def disable_user(session: Session, login: str) -> bool:
    user = session.scalar(select(User).where(User.login == login.strip().lower()))
    if user is None:
        return False
    user.active = False
    session.execute(delete(AuthSession).where(AuthSession.user_id == user.id))
    session.commit()
    return True


def user_dict(u: User) -> dict:
    return {"id": u.id, "login": u.login, "name": u.name, "role": u.role, "role_title": ROLES.get(u.role, u.role)}
