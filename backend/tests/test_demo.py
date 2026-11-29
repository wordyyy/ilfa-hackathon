from sqlalchemy import select

from app.db import Communication, Patient
from app.demo import reset_demo, seed_demo

DOC = "Миловзорова Арина Романовна"


def test_seed_and_reset(session_factory, add_visit, client):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment="Презентация плана")
    with session_factory() as s:
        assert seed_demo(s, count=5) == 1  # в очереди только Иванов
        p = s.get(Patient, pid)
        assert p.phone == "+79000000001" and p.marketing_consent
    assert client.post(f"/api/patients/{pid}/communications", json={"text": "Привет"}).status_code == 201
    with session_factory() as s:
        assert reset_demo(s) == 1
        p = s.get(Patient, pid)
        assert p.phone is None and not p.marketing_consent and p.note is None
        assert s.scalars(select(Communication)).all() == []


def test_seed_keeps_real_contacts(session_factory, add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    real = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment="Презентация плана")
    other = add_visit("Сидоров Сидор", "2026-01-01", [("Лечение кариеса", DOC, 1000)])
    with session_factory() as s:
        p = s.get(Patient, real)
        p.phone, p.note = "+79161234567", "звонить вечером"
        s.commit()
        assert seed_demo(s, count=5) == 1
        assert s.get(Patient, real).phone == "+79161234567" and s.get(Patient, real).note == "звонить вечером"
        assert s.get(Patient, other).phone == "+79000000001"
        reset_demo(s)
        assert s.get(Patient, real).phone == "+79161234567"
