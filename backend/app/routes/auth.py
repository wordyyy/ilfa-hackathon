import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..auth import (
    DUMMY_HASH,
    SESSION_COOKIE,
    SESSION_DAYS,
    create_session,
    current_user,
    user_dict,
    verify_password,
)
from ..db import AuthSession, User, get_session

router = APIRouter()

MAX_FAILURES = 5
LOCK_SECONDS = 10 * 60
_failures: dict[tuple[str, str], deque[float]] = defaultdict(deque)


def reset_login_limits() -> None:
    _failures.clear()


def _recent_failures(key: tuple[str, str]) -> deque[float]:
    attempts = _failures[key]
    while attempts and attempts[0] < time.monotonic() - LOCK_SECONDS:
        attempts.popleft()
    return attempts


class LoginIn(BaseModel):
    login: str
    password: str


@router.post("/api/auth/login")
def login(body: LoginIn, request: Request, response: Response, session: Session = Depends(get_session)):
    login_name = body.login.strip().lower()
    key = (login_name, request.client.host if request.client else "")
    attempts = _recent_failures(key)
    if len(attempts) >= MAX_FAILURES:
        wait = int(attempts[0] + LOCK_SECONDS - time.monotonic()) // 60 + 1
        raise HTTPException(429, f"Слишком много неудачных попыток входа — попробуйте через {wait} мин.")
    user = session.scalar(select(User).where(User.login == login_name))
    ok = verify_password(body.password, user.password_hash if user else DUMMY_HASH)
    if user is None or not user.active or not ok:
        attempts.append(time.monotonic())
        raise HTTPException(401, "Неверный логин или пароль")
    _failures.pop(key, None)
    token = create_session(session, user)
    response.set_cookie(SESSION_COOKIE, token, max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax")
    return user_dict(user)


@router.post("/api/auth/logout")
def logout(request: Request, response: Response, session: Session = Depends(get_session)):
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        session.execute(delete(AuthSession).where(AuthSession.token == token))
        session.commit()
    response.delete_cookie(SESSION_COOKIE)
    return {"ok": True}


@router.get("/api/auth/me")
def me(user: User = Depends(current_user)):
    return user_dict(user)
