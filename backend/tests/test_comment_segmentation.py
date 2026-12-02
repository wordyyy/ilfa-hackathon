import asyncio
import json
from functools import partial
from io import BytesIO

import httpx
import pytest
from openpyxl import Workbook
from sqlalchemy import select

from app import comment_segmentation
from app.db import CommentSegmentation, Patient


def _receipt(comment: str, number: int = 713, day: str = "2026-06-01") -> bytes:
    book = Workbook()
    for row in [
        ("№", number), ("Дата визита", day), ("Фамилия", "Приватный"), ("Имя", "Пациент"),
        ("Комментарий", comment), ("Товары и услуги",),
        ("Наименование", "Врач", "Количество", "Цена", "Сумма"),
        ("Осмотр", "Приватный врач", 1, 2000, 2000),
    ]:
        book.active.append(row)
    output = BytesIO()
    book.save(output)
    return output.getvalue()


def _import(client, comment, **options):
    r = client.post("/api/import", files={"files": ("receipt.xlsx", _receipt(comment, **options))})
    assert r.status_code == 200
    assert not r.json()["errors"]


def _intercept(monkeypatch, handler):
    client = httpx.AsyncClient
    monkeypatch.setattr(
        comment_segmentation.httpx, "AsyncClient", partial(client, transport=httpx.MockTransport(handler)),
    )


def test_import_merges_model_segment_with_rule_segment(client, session_factory, add_visit, monkeypatch):
    add_visit("Другой Пациент", "2026-09-29", [("Осмотр", "Врач", 10000)])
    _import(client, "Пациент Приватный, +7 000 555 01 02. Провести профгигиену.")
    with session_factory() as session:
        patient = session.scalar(select(Patient).where(Patient.last_name == "Приватный"))
        patient_id = patient.id
        job = session.get(CommentSegmentation, patient_id)
        assert job.visit_number == 713 and job.checked_through is None
    path = f"/api/patients/{patient_id}/recommendations"
    assert client.get(path).json()["primary_segment"] == "one_time"

    def receiver(request):
        assert request.url.path == "/v1/systemone"
        data = json.loads(request.content)
        assert data["state"]["comment_clauses"] == ["провести профгигиену"]
        assert data["state"]["crm"] == {
            "behavior_segment": "casual", "primary_segment": "one_time", "segments": {"one_time": 121},
        }
        assert "приватн" not in request.content.decode().lower()
        assert "555" not in request.content.decode()
        return httpx.Response(200, json={"answers": {"segment": {"choice": "hygiene_due"}}})

    _intercept(monkeypatch, receiver)
    assert asyncio.run(comment_segmentation.process_one(session_factory))
    assert not asyncio.run(comment_segmentation.process_one(session_factory))
    card = client.get(path).json()
    assert card["primary_segment"] == "one_time"
    assert {s["code"]: s["sources"] for s in card["segments"]} == {
        "one_time": ["rules"], "hygiene_due": ["kev-4b"],
    }
    assert [draft["segment"] for draft in card["recommendations"]] == ["one_time"]
    for segment in ("one_time", "hygiene_due"):
        assert client.get("/api/queue", params={"segment": segment}).json()["total"] == 1
        membership = client.get(f"/api/segments/reason/{segment}/patients")
        assert membership.status_code == 200
        assert membership.json()["total"] == 1
    counts = {s["code"]: s["count"] for s in client.get("/api/segments").json()["segments"]}
    assert counts["one_time"] == counts["hygiene_due"] == 1

    # Исправление того же чека сразу убирает устаревшую классификацию.
    _import(client, "")
    assert [s["code"] for s in client.get(path).json()["segments"]] == ["one_time"]


def test_pending_comment_analysis_retries_and_discards_outdated_response(client, session_factory, monkeypatch):
    _import(client, "Рекомендована гигиена.")

    def unavailable(_):
        return httpx.Response(503)

    _intercept(monkeypatch, unavailable)
    assert asyncio.run(comment_segmentation.process_one(session_factory))
    assert not asyncio.run(comment_segmentation.process_one(session_factory))
    _import(client, "Рекомендована гигиена.")

    def later_import(request):
        data = json.loads(request.content)
        assert data["state"]["related_visits"] == [{"days_from_comment": -31, "categories": ["diagnostics"]}]
        _import(client, "Гигиена отменена.")
        return httpx.Response(200, json={"answers": {"segment": {"choice": "hygiene_due"}}})

    _import(client, "", number=712, day="2026-05-01")
    _intercept(monkeypatch, later_import)
    assert asyncio.run(comment_segmentation.process_one(session_factory))
    with session_factory() as session:
        job = session.scalar(select(CommentSegmentation))
        assert job.segment is None and job.checked_through is None


def test_catalog_keeps_both_reasons_for_a_recommendation_missing_from_legacy_rules(
    client, session_factory, monkeypatch,
):
    _import(client, "Рекомендована профессиональная гигиена.")
    _intercept(monkeypatch, lambda _: httpx.Response(200, json={"answers": {"segment": {"choice": "hygiene_due"}}}))
    assert asyncio.run(comment_segmentation.process_one(session_factory))
    with session_factory() as session:
        patient_id = session.scalar(select(Patient.id))

    for reason in ("unfinished", "hygiene_due"):
        response = client.get(f"/api/segments/reason/{reason}/patients")
        assert response.status_code == 200
        assert [row["id"] for row in response.json()["items"]] == [patient_id]
    catalog = client.get("/api/segments/catalog").json()
    counts = {row["code"]: row["patients"] for row in catalog["reasons"]}
    assert counts["unfinished"] == counts["hygiene_due"] == 1


@pytest.mark.parametrize("comment", ["Обсудили лечение.", "Гигиена выполнена. Гигиена не требуется."])
def test_model_cannot_confirm_a_rule_topic_without_a_comment_reference(
    client, session_factory, add_visit, monkeypatch, comment,
):
    patient_id = add_visit("Приватный Пациент", "2026-01-01", [("Профессиональная гигиена", "Врач", 2000)])
    _import(client, comment)

    def repeats_rule(request):
        state = json.loads(request.content)["state"]
        assert "hygiene_due" in state["crm"]["segments"]
        if comment.startswith("Гигиена"):
            assert "гигиена не требуется" in state["comment_clauses"]
        return httpx.Response(200, json={"answers": {"segment": {"choice": "hygiene_due"}}})

    _intercept(monkeypatch, repeats_rule)
    assert asyncio.run(comment_segmentation.process_one(session_factory))
    with session_factory() as session:
        job = session.get(CommentSegmentation, patient_id)
        assert job.checked_through is not None and job.segment is None
    card = client.get(f"/api/patients/{patient_id}/recommendations").json()
    hygiene = next(reason for reason in card["segments"] if reason["code"] == "hygiene_due")
    assert hygiene["sources"] == ["rules"]
