import itertools
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import db
from app.auth import upsert_user
from app.default_templates import seed_templates
from app.main import app
from app.routes import auth as auth_routes


@pytest.fixture
def session_factory():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    db.Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    with factory() as s:
        seed_templates(s)
    return factory


@pytest.fixture
def client(session_factory, monkeypatch):
    monkeypatch.setenv("ILFA_RECOMMENDATION_AS_OF", "2026-09-30")

    def override():
        with session_factory() as s:
            yield s
    app.dependency_overrides[db.get_session] = override
    auth_routes.reset_login_limits()
    with session_factory() as s:
        upsert_user(s, "admin", "Админ Тестовый", "admin", "secret-1")
        upsert_user(s, "manager", "Менеджер Тестовый", "manager", "secret-2")
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"login": "admin", "password": "secret-1"}).status_code == 200
    yield c
    app.dependency_overrides.clear()


@pytest.fixture
def anon(client):
    return TestClient(app)


@pytest.fixture
def manager_client(client):
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"login": "manager", "password": "secret-2"}).status_code == 200
    return c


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
            s.add(db.Visit(number=next(numbers), patient=p, visit_date=date.fromisoformat(day), comment=comment, sex=sex,
                           items=[db.VisitItem(service=srv, doctor=doc, qty=1, price=amt, amount=amt)
                                  for srv, doc, amt in items]))
            s.commit()
            return p.id
    return _add
