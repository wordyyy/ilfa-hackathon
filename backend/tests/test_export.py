from io import BytesIO

from openpyxl import load_workbook

DOC = "Миловзорова Арина Романовна"


def test_export_queue_xlsx(client, add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)],
              comment="Рекомендована профессиональная гигиена")
    r = client.get("/api/queue/export", params={"segment": "unfinished"})
    assert r.status_code == 200 and "spreadsheetml" in r.headers["content-type"]
    rows = list(load_workbook(BytesIO(r.content)).active.iter_rows(values_only=True))
    assert rows[0][0] == "Пациент" and rows[1][0] == "Иванов Иван" and rows[1][3] == "Незавершённое лечение"
    assert len(rows) == 2


def test_unknown_segment_rejected(client):
    assert client.get("/api/queue/export", params={"segment": 'x"\r\nSet-Cookie: a=b'}).status_code == 422
    assert client.get("/api/queue", params={"segment": "nope"}).status_code == 422


def test_export_hides_phone_without_consent_and_escapes_formulas(client, add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    pid = add_visit("=HYPERLINK(1) Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)],
                    comment="Презентация плана лечения")
    client.patch(f"/api/patients/{pid}", json={"phone": "+7 916 000 00 00"})
    ws = load_workbook(BytesIO(client.get("/api/queue/export").content)).active
    assert ws["B2"].value in (None, "")  # телефон без согласия не выгружаем
    assert ws["A2"].data_type == "s" and ws["A2"].value.startswith("=HYPERLINK")
    client.patch(f"/api/patients/{pid}", json={"marketing_consent": True})
    ws = load_workbook(BytesIO(client.get("/api/queue/export").content)).active
    assert ws["B2"].value == "+79160000000"
