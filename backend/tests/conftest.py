import itertools
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import db
from app.default_templates import seed_templates
from app.main import app


@pytest.fixture
def session_factory():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    db.Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    with factory() as s:
        seed_templates(s)
    return factory


@pytest.fixture
def client(session_factory):
    def override():
        with session_factory() as s:
            yield s
    app.dependency_overrides[db.get_session] = override
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def add_visit(session_factory):
    """add_visit("Иванов Иван", "2026-08-01", [(услуга, врач, сумма)], comment=..., sex=...) -> patient_id"""
    numbers = itertools.count(1)

    def _add(name, day, items=(), comment=None, sex=None):
        last, first = name.split()
        with session_factory() as s:
            p = s.scalar(select(db.Patient).where(db.Patient.last_name == last, db.Patient.first_name == first))
            if p is None:
                p = db.Patient(last_name=last, first_name=first, sex=sex)
                s.add(p)
            s.add(db.Visit(number=next(numbers), patient=p, visit_date=date.fromisoformat(day), comment=comment,
                           items=[db.VisitItem(service=srv, doctor=doc, qty=1, price=amt, amount=amt)
                                  for srv, doc, amt in items]))
            s.commit()
            return p.id
    return _add
