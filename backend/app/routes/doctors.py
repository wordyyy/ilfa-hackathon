"""Контроль за врачами — только для администратора: возврат пациентов и средний чек по группам услуг."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import require_admin
from ..db import get_session
from ..doctors import build_doctor_stats
from ..profiles import as_of, load_histories

router = APIRouter(dependencies=[Depends(require_admin)])


@router.get("/api/doctors")
def doctors(session: Session = Depends(get_session)):
    return build_doctor_stats(load_histories(session), as_of(session))
