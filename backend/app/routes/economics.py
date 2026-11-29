from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..db import get_session
from ..economics import economics_base

router = APIRouter()


@router.get("/api/economics")
def economics(session: Session = Depends(get_session)):
    """База для расчёта: размер сегментов, средний чек, допущения конверсии и затрат, средний месяц."""
    return economics_base(session)
