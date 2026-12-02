"""Карточка визита в .xls и в пересохранённом Excel .xlsx разбирается одинаково; ошибки — понятным текстом."""
import io
import re
import zipfile
from datetime import date, datetime
from pathlib import Path

import openpyxl
import pytest
import xlrd

from app.parser import ParseError, parse_visit

RAW = Path(__file__).resolve().parents[2] / "data" / "raw"


def xlsx(rows) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    for row in rows:
        ws.append(list(row))
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


CARD = [
    ("№", 104697),
    ("Дата визита", "11.10.2025"),
    ("Склад", None),
    ("Фамилия", "Иванова"),
    ("Имя", "Мария"),
    ("Пол", "Жен"),
    ("Автор", "ООО ЦСС Ильфа"),
    ("Комментарий", "перенос с 04.10"),
    (None,),
    ("Товары и услуги",),
    ("Наименование", "Врач", "Количество", "Цена", "Сумма"),
    ("Профессиональная гигиена", "КОРОЛЕВА ИРИНА АЛЕКСЕЕВНА", 1, 6000, 5400.5),
    ("Консультация", None, None, "1 500,00", "1 500,00"),
]


def test_xlsx_card_is_parsed():
    v = parse_visit(xlsx(CARD))
    assert (v.number, v.visit_date, v.last_name, v.first_name, v.sex) == (104697, date(2025, 10, 11), "Иванова", "Мария", "F")
    assert (v.author, v.comment) == ("ООО ЦСС Ильфа", "перенос с 04.10")
    assert [(i.service, i.doctor, i.qty, i.price, i.amount) for i in v.items] == [
        ("Профессиональная гигиена", "Королева Ирина Алексеевна", 1.0, 6000.0, 5400.5),
        ("Консультация", None, 1.0, 1500.0, 1500.0),
    ]


def test_xlsx_date_stored_as_excel_date():
    rows = [r if r[0] != "Дата визита" else ("Дата визита", datetime(2026, 9, 30)) for r in CARD]
    assert parse_visit(xlsx(rows)).visit_date == date(2026, 9, 30)


def test_xlsx_without_items():
    assert parse_visit(xlsx(CARD[:-2])).items == []


@pytest.mark.parametrize("content, text", [(b"", "Файл пустой"), (b"not excel at all", "не таблица Excel")])
def test_unreadable_file_explained(content, text):
    with pytest.raises(ParseError, match=text):
        parse_visit(content)


def test_broken_xlsx_explained():
    with pytest.raises(ParseError, match="не таблица Excel"):
        parse_visit(b"PK\x03\x04" + b"\x00" * 40)


@pytest.mark.skipif(not any(RAW.rglob("*.xls")), reason="нет выгрузок в data/raw")
def test_real_xls_and_its_xlsx_copy_match():
    for path in sorted(RAW.rglob("*.xls"))[:50]:
        sheet = xlrd.open_workbook(str(path)).sheet_by_index(0)
        rows = [[None if c == "" else c for c in sheet.row_values(r)] for r in range(sheet.nrows)]
        assert parse_visit(xlsx(rows)) == parse_visit(path.read_bytes()), path.name


def _zip(entries) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in entries:
            z.writestr(name, data)
    return buf.getvalue()


def test_upload_xlsx_and_zip_skips_service_files(client):
    card = xlsx(CARD)
    second = xlsx([r if r[0] != "№" else ("№", 104698) for r in CARD])
    archive = _zip([("выгрузка/Визит № 104698.xlsx", second), ("__MACOSX/выгрузка/._Визит № 104698.xlsx", b"\x00\x05"),
                    ("выгрузка/~$Визит № 104698.xlsx", b"lock"), ("readme.txt", b"hi")])
    r = client.post("/api/import", files=[("files", ("Визит № 104697.xlsx", card)), ("files", ("архив.zip", archive))])
    assert r.status_code == 200
    assert r.json() == {"files": 2, "created": 2, "updated": 0, "new_patients": 1, "errors": []}


def test_upload_broken_zip_reported_not_crashed(client):
    r = client.post("/api/import", files=[("files", ("архив.zip", b"PK\x03\x04broken")), ("files", ("Визит.xlsx", xlsx(CARD)))])
    assert r.status_code == 200
    body = r.json()
    assert body["created"] == 1
    assert body["errors"] == [{"file": "архив.zip", "error": "Архив повреждён или защищён паролем"}]


def test_upload_without_cards_explains_formats(client):
    r = client.post("/api/import", files=[("files", ("визиты.pdf", b"%PDF"))])
    assert r.status_code == 400
    assert ".xlsx" in r.json()["detail"]


def _patch_sheet(data: bytes, change) -> bytes:
    """Переписывает xml первого листа в .xlsx — так делают сторонние генераторы таблиц."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as src, zipfile.ZipFile(out, "w") as dst:
        for info in src.infolist():
            body = src.read(info)
            if info.filename == "xl/worksheets/sheet1.xml":
                body = change(body.decode()).encode()
            dst.writestr(info, body)
    return out.getvalue()


def test_xlsx_without_or_with_wrong_dimension_is_read_fully():
    plain = parse_visit(xlsx(CARD))
    no_dim = _patch_sheet(xlsx(CARD), lambda x: re.sub(r"<dimension[^>]*/>", "", x))
    wrong_dim = _patch_sheet(xlsx(CARD), lambda x: re.sub(r'<dimension ref="[^"]*"', '<dimension ref="A1"', x))
    assert "<dimension" not in zipfile.ZipFile(io.BytesIO(no_dim)).read("xl/worksheets/sheet1.xml").decode()
    assert parse_visit(no_dim) == plain  # пустые строки без размеров листа приходят пустыми кортежами
    assert parse_visit(wrong_dim) == plain


def test_xlsx_date_as_time_fraction_is_an_error():
    rows = [r if r[0] != "Дата визита" else ("Дата визита", 0.5) for r in CARD]
    with pytest.raises(ParseError, match="дату визита"):
        parse_visit(xlsx(rows))


def test_broken_member_in_zip_reported_and_others_imported(client):
    good = _zip([("Визит № 104697.xlsx", xlsx(CARD)), ("Визит № 2.xls", b"x" * 3000)])
    at = good.index(b"x" * 3000)
    broken = good[:at] + b"y" * 10 + good[at + 10:]  # портим содержимое второго файла: не сойдётся контрольная сумма
    r = client.post("/api/import", files=[("files", ("выгрузка.zip", broken))])
    assert r.status_code == 200
    body = r.json()
    assert body["created"] == 1
    assert body["errors"] == [{"file": "Визит № 2.xls", "error": "Файл в архиве повреждён или защищён паролем"}]


def test_windows_zip_names_are_readable(client):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(zipfile.ZipInfo("placehold.xls"), b"not excel")
    name = "Визит № 1.xls".encode("cp866")  # проводник Windows пишет имена в cp866 и без флага UTF-8
    assert len(name) == len(b"placehold.xls")
    raw = buf.getvalue().replace(b"placehold.xls", name)
    r = client.post("/api/import", files=[("files", ("архив.zip", raw))])
    assert r.status_code == 200
    assert r.json()["errors"][0]["file"] == "Визит № 1.xls"
