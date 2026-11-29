"""Смоук-тесты на реальной базе (сначала: uv run python -m app.cli import ../data/raw)."""
import pytest
from fastapi.testclient import TestClient

from app.db import DEFAULT_DB
from app.main import app

pytestmark = pytest.mark.skipif(not DEFAULT_DB.exists(), reason="нет data/ilfa.db — сначала импорт")

client = TestClient(app)


def test_summary_matches_source():
    s = client.get("/api/stats/summary").json()
    assert s["patients"] == 1918 and s["visits"] == 8652
    assert abs(s["revenue"] - 129_217_716.86) < 1
    assert len(s["by_month"]) == 12


def test_patients_list_and_card():
    r = client.get("/api/patients", params={"sort": "ltv", "limit": 3}).json()
    assert r["total"] == 1918 and len(r["items"]) == 3
    top = r["items"][0]
    card = client.get(f"/api/patients/{top['id']}").json()
    assert card["visits_count"] == top["visits"] and abs(card["ltv"] - top["ltv"]) < 1


def test_search():
    r = client.get("/api/patients", params={"q": "Фамилия 1392 "}).json()
    assert r["total"] >= 1
