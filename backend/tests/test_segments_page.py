"""Страница «Сегменты»: каталог всех сегментов с долями и пациенты выбранного сегмента — для рассылок."""

from io import BytesIO

import pytest
from openpyxl import load_workbook

from app.profiles import compute_profiles
from app.recommender import features_of

DOC = "Миловзорова Арина Романовна"


@pytest.fixture
def base(add_visit, client):
    """Срез 30.09.2026. Лояльный, потерянный, случайный (с незавершённым лечением) и новый пациенты."""
    ids = {}
    for month in ("05", "06", "07", "08", "09"):
        ids["loyal"] = add_visit("Верная Вера", f"2026-{month}-30", [("Профессиональная гигиена", DOC, 6000)])
    for month in ("10", "11", "12"):
        ids["lost"] = add_visit("Ушедший Олег", f"2025-{month}-10", [("Лечение кариеса", DOC, 9000)])
    add_visit("Ушедший Олег", "2026-01-10", [("Лечение кариеса", DOC, 9000)])
    add_visit("Ушедший Олег", "2026-02-10", [("Лечение кариеса", DOC, 9000)])
    ids["casual"] = add_visit(
        "Разовый Роман", "2026-03-01", [("Лечение кариеса", DOC, 5000)],
        comment="Презентация плана. Рекомендовано лечение кариеса.",
    )
    ids["new"] = add_visit("=Новая Нина", "2026-09-01", [("Консультация", DOC, 1000)])
    client.patch(f"/api/patients/{ids['lost']}", json={"phone": "+7 916 111-11-11", "marketing_consent": True})
    client.patch(f"/api/patients/{ids['casual']}", json={"phone": "+7 916 222-22-22"})
    return ids


def test_catalog_names_every_segment_with_share(client, base):
    data = client.get("/api/segments/catalog").json()
    assert data["patients"] == 4 and data["as_of"] == "2026-09-30"
    behavior = {s["code"]: s for s in data["behavior"]}
    assert list(behavior) == ["loyal", "growing", "new", "cooling", "episodic", "lost", "casual"]
    assert {c: s["patients"] for c, s in behavior.items() if s["patients"]} == {"loyal": 1, "new": 1, "lost": 1, "casual": 1}
    assert sum(s["share"] for s in data["behavior"]) == 1
    assert behavior["lost"]["title"] == "Потерянные" and behavior["lost"]["revenue_share"] == round(45000 / 81000, 4)
    assert behavior["lost"]["reachable"] == 1 and behavior["casual"]["reachable"] == 0  # телефон без согласия не считается
    assert behavior["loyal"]["offer"] and behavior["loyal"]["action"]
    reasons = {s["code"]: s for s in data["reasons"]}
    assert len(reasons) == 9 and reasons["unfinished"]["patients"] == 1 and reasons["unfinished"]["share"] == 0.25
    assert reasons["hygiene_due"]["patients"] == 0


def test_segment_patients(client, base):
    r = client.get("/api/segments/behavior/lost/patients").json()
    assert r["total"] == 1 and r["segment"]["title"] == "Потерянные"
    row = r["items"][0]
    assert (row["id"], row["last_name"], row["visits"], row["ltv"], row["phone"]) == (base["lost"], "Ушедший", 5, 45000, "+79161111111")
    assert row["behavior"] == "Потерянные" and row["days_since_last"] == 232
    casual = client.get("/api/segments/behavior/casual/patients").json()["items"][0]
    assert casual["phone"] is None and casual["consent"] is False  # нет согласия — телефон не показываем
    assert casual["reason"] == "Незавершённое лечение"
    by_reason = client.get("/api/segments/reason/unfinished/patients").json()
    assert [i["id"] for i in by_reason["items"]] == [base["casual"]]
    assert client.get("/api/segments/behavior/growing/patients").json() == {
        "total": 0, "items": [], "segment": {"kind": "behavior", "code": "growing", "title": "Растущие"}}


def test_segment_patients_paging_and_search(client, add_visit, base):
    for i in range(3):
        add_visit(f"Случайный{i} Пациент", "2026-02-01", [("Лечение кариеса", DOC, 1000 * (i + 1))])
    page = client.get("/api/segments/behavior/casual/patients", params={"limit": 2, "offset": 2}).json()
    assert page["total"] == 4 and [i["ltv"] for i in page["items"]] == [2000, 1000]  # по убыванию выручки
    found = client.get("/api/segments/behavior/casual/patients", params={"q": "разовый"}).json()
    assert found["total"] == 1 and found["items"][0]["last_name"] == "Разовый"


@pytest.mark.parametrize("path", ["/api/segments/behavior/nope/patients", "/api/segments/other/lost/patients",
                                  "/api/segments/reason/loyal/export"])
def test_unknown_segment_is_404(client, base, path):
    assert client.get(path).status_code == 404


def test_segments_need_login_and_work_for_manager(anon, manager_client, base):
    assert anon.get("/api/segments/catalog").status_code == 401
    assert anon.get("/api/segments/behavior/lost/export").status_code == 401
    assert manager_client.get("/api/segments/behavior/lost/patients").json()["total"] == 1


def test_export_for_mailing(client, base):
    r = client.get("/api/segments/behavior/lost/export")
    assert r.status_code == 200 and "ilfa-segment-lost.xlsx" in r.headers["content-disposition"]
    rows = list(load_workbook(BytesIO(r.content)).active.iter_rows(values_only=True))
    assert rows[0][:3] == ("Пациент", "Телефон", "Согласие на сообщения")
    assert rows[1][:3] == ("Ушедший Олег", "+79161111111", "да") and len(rows) == 2
    sheet = load_workbook(BytesIO(r.content)).active
    last_visit = sheet.cell(row=2, column=rows[0].index("Последний визит") + 1)
    assert last_visit.number_format == "DD.MM.YY" and last_visit.value.date().isoformat() == "2026-02-10"  # дата — как в интерфейсе
    casual = list(load_workbook(BytesIO(client.get("/api/segments/behavior/casual/export").content)).active.iter_rows(values_only=True))
    assert casual[1][:3] == ("Разовый Роман", None, "нет")  # без согласия телефон в файл не попадает
    cell = load_workbook(BytesIO(client.get("/api/segments/behavior/new/export").content)).active["A2"]
    assert cell.value == "=Новая Нина" and cell.data_type == "s"  # имя с «=» не становится формулой


def test_model_gets_behavior_segment(session_factory, base):
    """Контракт модели подбора шаблонов: тот же сегмент, что на странице, приходит признаком `rfm`."""
    with session_factory() as session:
        profiles = compute_profiles(session)
    assert features_of(profiles[base["lost"]])["rfm"] == "lost"
    assert features_of(profiles[base["loyal"]])["rfm"] == "loyal"
    assert features_of(profiles[base["casual"]])["segments"][0] == "unfinished"
