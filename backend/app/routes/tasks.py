import threading
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import current_user, utcnow
from ..clock import clinic_today
from ..db import Communication, Patient, Task, User, get_session

router = APIRouter()
DUPLICATE_WINDOW = timedelta(minutes=2)  # та же задача тому же пациенту за 2 минуты — повтор, а не новая
_CREATE_LOCK = threading.Lock()  # бэкенд — один процесс uvicorn, синхронные обработчики идут в пуле потоков


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    due_date: date

    @field_validator("title")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Пустая задача")
        return v.strip()


class TaskPatch(BaseModel):
    done: bool


def task_dict(t: Task, patient: Patient, author: str | None, source: Communication | None = None) -> dict:
    day = clinic_today()
    source_info = None
    contact = None
    if source is not None:
        details = {"outcome": source.outcome, "channel": source.channel}
        source_info = {"date": source.created_at, **details}
        contact = {"id": source.id, "created_at": source.created_at, **details}
    return {
        "id": t.id, "patient_id": t.patient_id, "patient_name": f"{patient.last_name} {patient.first_name}",
        "title": t.title, "due_date": t.due_date, "done": t.done, "done_at": t.done_at, "created_at": t.created_at,
        "author": author, "overdue": not t.done and t.due_date < day,
        "due_today": not t.done and t.due_date == day,
        # задача поставлена итогом контакта — откуда она взялась
        "source": source_info,
        "contact": contact,
    }


def _rows(session: Session, *where, order=()):
    stmt = (select(Task, Patient, User.name, Communication).join(Patient, Patient.id == Task.patient_id)
            .outerjoin(User, User.id == Task.user_id).outerjoin(Communication, Communication.task_id == Task.id)
            .where(*where).order_by(*order))
    return [task_dict(t, p, name, c) for t, p, name, c in session.execute(stmt)]


@router.get("/api/tasks")
def list_tasks(status: Literal["open", "done"] = "open", session: Session = Depends(get_session)):
    if status == "open":
        return _rows(session, Task.done.is_(False), order=(Task.due_date, Task.id))
    return _rows(session, Task.done.is_(True), order=(Task.done_at.desc(), Task.id.desc()))[:200]


@router.get("/api/tasks/summary")
def summary(session: Session = Depends(get_session)):
    due = session.scalar(select(func.count(Task.id)).where(Task.done.is_(False), Task.due_date <= clinic_today()))
    return {"due": due}


@router.get("/api/patients/{patient_id}/tasks")
def patient_tasks(patient_id: int, session: Session = Depends(get_session)):
    return _rows(session, Task.patient_id == patient_id, order=(Task.done, Task.due_date, Task.id))


@router.post("/api/patients/{patient_id}/tasks", status_code=201)
def create_task(patient_id: int, body: TaskIn, session: Session = Depends(get_session),
                user: User = Depends(current_user)):
    patient = session.get(Patient, patient_id)
    if patient is None:
        raise HTTPException(404, "Пациент не найден")
    with _CREATE_LOCK:  # проверка и запись — одним шагом: два одновременных запроса не создадут две задачи
        return _create_task(session, patient, body, user)


def _create_task(session: Session, patient: Patient, body: TaskIn, user: User) -> dict:
    same = session.scalar(select(Task).where(
        Task.patient_id == patient.id, Task.user_id == user.id, Task.title == body.title,
        Task.due_date == body.due_date, Task.done.is_(False),
        Task.created_at >= utcnow() - DUPLICATE_WINDOW).order_by(Task.id.desc()))
    if same is not None:  # двойной клик или повторная отправка формы — вторую такую же задачу не создаём
        return task_dict(same, patient, user.name) | {"duplicate": True}
    t = Task(patient_id=patient.id, user_id=user.id, title=body.title, due_date=body.due_date)
    session.add(t)
    session.commit()
    session.refresh(t)
    return task_dict(t, patient, user.name)


@router.patch("/api/tasks/{task_id}")
def update_task(task_id: int, body: TaskPatch, session: Session = Depends(get_session)):
    t = session.get(Task, task_id)
    if t is None:
        raise HTTPException(404, "Задача не найдена")
    t.done = body.done
    t.done_at = utcnow() if body.done else None
    session.commit()
    author = session.get(User, t.user_id).name if t.user_id else None
    source = session.scalar(select(Communication).where(Communication.task_id == t.id))
    return task_dict(t, session.get(Patient, t.patient_id), author, source)
