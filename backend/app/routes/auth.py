from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..auth import SESSION_COOKIE, SESSION_DAYS, create_session, current_user, user_dict, verify_password
from ..db import AuthSession, User, get_session

router = APIRouter()


class LoginIn(BaseModel):
    login: str
    password: str


@router.post("/api/auth/login")
def login(body: LoginIn, response: Response, session: Session = Depends(get_session)):
    user = session.scalar(select(User).where(User.login == body.login.strip().lower()))
    if user is None or not user.active or not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Неверный логин или пароль")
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
