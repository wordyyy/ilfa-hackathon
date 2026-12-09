from types import SimpleNamespace

from sqlalchemy import select

from app.db import Communication, Patient
from app.demo import reset_demo, seed_demo
from app.routes import queue as queue_routes

DOC = "Миловзорова Арина Романовна"
HYGIENE = "Рекомендована профессиональная гигиена"


def test_seed_and_reset(session_factory, add_visit, client):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment=HYGIENE)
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


def test_seed_keeps_real_contacts(session_factory, add_visit, client):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    real = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment=HYGIENE)
    other = add_visit("Сидоров Сидор", "2026-01-01", [("Лечение кариеса", DOC, 1000)], comment=HYGIENE)
    with session_factory() as s:
        p = s.get(Patient, real)
        p.phone, p.note = "+79161234567", "звонить вечером"
        s.commit()
        assert seed_demo(s, count=5) == 1
        assert s.get(Patient, real).phone == "+79161234567" and s.get(Patient, real).note == "звонить вечером"
        assert s.get(Patient, other).phone == "+79000000001"
        reset_demo(s)
        assert s.get(Patient, real).phone == "+79161234567"


def test_seed_prefers_patients_ready_for_contact(session_factory, add_visit, monkeypatch):
    """На показе писать можно только «готовым» (с шаблоном или своим текстом): им контакты достаются первыми."""
    ids = [add_visit(f"Пациент{n} Тест", "2026-01-01", [("Осмотр", DOC, 1000)]) for n in range(4)]
    statuses = ["needs_review", "no_template", "ready", "ready"]  # порядок очереди: сначала «не готовые»
    queue = [SimpleNamespace(status=st, profile=SimpleNamespace(patient_id=pid)) for pid, st in zip(ids, statuses)]
    monkeypatch.setattr(queue_routes, "_sorted_queue", lambda *a: queue)
    with session_factory() as s:
        assert seed_demo(s, count=3) == 3
        phones = {pid: s.get(Patient, pid).phone for pid in ids}
    assert [phones[pid] for pid in ids[1:]] == ["+79000000001", "+79000000002", "+79000000003"]  # готовые — первыми
    assert phones[ids[0]] is None  # сверка — только если контактов хватило
