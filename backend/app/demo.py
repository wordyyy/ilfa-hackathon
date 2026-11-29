"""Демо для защиты: тестовые телефоны и согласия у первых пациентов очереди, и обратный сброс."""

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .db import Communication, Patient, Task
from .profiles import compute_profiles

DEMO_PHONE_PREFIX = "+7900000"  # +7 900 000-XX-XX — заведомо несуществующие номера
DEMO_NOTE = "Демо-контакт для показа"


def seed_demo(session: Session, count: int = 30) -> int:
    queue = sorted((p for p in compute_profiles(session).values() if p.segment),
                   key=lambda p: (-p.priority, p.patient_id))
    filled = 0
    for prof in queue:
        if filled >= count:
            break
        p = session.get(Patient, prof.patient_id)
        if p.phone or (p.note and p.note != DEMO_NOTE):
            continue  # настоящие контакты и заметки менеджера не трогаем
        filled += 1
        p.phone, p.marketing_consent, p.note = f"{DEMO_PHONE_PREFIX}{filled:04d}", True, DEMO_NOTE
    session.commit()
    return filled


def reset_demo(session: Session) -> int:
    patients = session.scalars(select(Patient).where(Patient.phone.like(f"{DEMO_PHONE_PREFIX}%"))).all()
    ids = [p.id for p in patients]
    for p in patients:
        p.phone, p.marketing_consent = None, False
        if p.note == DEMO_NOTE:
            p.note = None
    if ids:
        session.execute(delete(Communication).where(Communication.patient_id.in_(ids)))
        session.execute(delete(Task).where(Task.patient_id.in_(ids)))
    session.commit()
    return len(ids)
