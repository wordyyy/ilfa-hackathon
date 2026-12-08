from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..db import get_session
from ..results import results

router = APIRouter()
PERIODS = (7, 30)


@router.get("/api/results")
def results_view(days: int | None = Query(None), session: Session = Depends(get_session)):
    """Факт возврата за 7 или 30 дней (без параметра — за всё время)."""
    if days is not None and days not in PERIODS:
        raise HTTPException(422, "Период — 7 или 30 дней")
    return results(session, days)
