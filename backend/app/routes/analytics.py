from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..analytics import build_analytics
from ..db import get_session
from ..profiles import as_of, load_histories

router = APIRouter()


@router.get("/api/analytics")
def analytics(session: Session = Depends(get_session)):
    """Удержание по когортам, RFM, входная услуга, дни недели — по всем выгрузкам."""
    return build_analytics(load_histories(session), as_of(session))
