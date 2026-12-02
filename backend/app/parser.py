"""Разбор карточки визита из информационной системы клиники: .xls или пересохранённая в Excel .xlsx.

Структура файла: сверху пары «ключ — значение» (№, Дата визита, Фамилия, Имя,
Пол, Автор, Комментарий…), затем строка-заголовок «Наименование | Врач |
Количество | Цена | Сумма» и под ней услуги визита (их может не быть).
"""

from __future__ import annotations

import io
import re
from dataclasses import dataclass, field
from datetime import date, datetime

import openpyxl
import xlrd
from openpyxl.utils.datetime import from_excel

ITEMS_HEADER = "Наименование"
SEX_MAP = {"муж": "M", "жен": "F"}


def person_name(text: str | None) -> str | None:
    """Имя, набранное капслоком («ОСМАНОВ ИЛЬЯС НАРИМАНОВИЧ»), — к обычному виду, чтобы врач писался одинаково."""
    if not text or not any(c.isalpha() for c in text) or text != text.upper():
        return text
    # каждая группа букв — с заглавной: «ИВАНОВА-ПЕТРОВА И.И.» → «Иванова-Петрова И.И.»
    return re.sub(r"[^\W\d_]+", lambda m: m[0].capitalize(), " ".join(text.split()))


class ParseError(ValueError):
    pass


@dataclass
class ParsedItem:
    service: str
    doctor: str | None
    qty: float
    price: float
    amount: float  # «Сумма» — фактически к оплате (с учётом скидки)


@dataclass
class ParsedVisit:
    number: int
    visit_date: date
    last_name: str
    first_name: str
    sex: str | None
    author: str | None
    comment: str | None
    items: list[ParsedItem] = field(default_factory=list)


def _text(value) -> str | None:
    s = str(value).strip() if value is not None else ""
    return s or None


def _num(value) -> float:
    if value in ("", None):
        return 0.0
    if isinstance(value, (int, float)):
        return float(value)
    return float(str(value).replace("\xa0", "").replace(" ", "").replace(",", "."))


def _date(value, datemode: int | None) -> date:
    """datemode — из .xls (1900/1904); None — .xlsx, где даты обычно уже приходят объектами."""
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, (int, float)):  # дата, сохранённая как число Excel
        try:
            d = xlrd.xldate_as_datetime(value, datemode) if datemode is not None else from_excel(value)
        except Exception:
            d = None
        if isinstance(d, datetime):
            return d.date()
        if isinstance(d, date):
            return d
        raise ParseError(f"Не удалось разобрать дату визита: {value!r}")  # в т. ч. число меньше 1 — это время, а не дата
    s = str(value).strip()
    for fmt in ("%d.%m.%Y", "%d.%m.%Y %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            pass
    raise ParseError(f"Не удалось разобрать дату визита: {s!r}")


UNREADABLE = "Файл повреждён или это не таблица Excel (.xls, .xlsx)"


COLUMNS = 5  # Наименование | Врач | Количество | Цена | Сумма


def _rows(content: bytes) -> tuple[list[list], int | None]:
    """Строки первого листа (пустые ячейки — "", не короче COLUMNS) и datemode для дат-чисел.

    Формат определяется по содержимому, а не по имени файла.
    """
    if not content:
        raise ParseError("Файл пустой")
    try:
        if content.startswith(b"PK\x03\x04"):  # .xlsx — это zip-контейнер
            book = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
            try:
                sheet = book.worksheets[0]
                sheet.reset_dimensions()  # размеры листа в файле бывают неверными или отсутствуют — читаем всё, что есть
                rows, datemode = [["" if c is None else c for c in r] for r in sheet.iter_rows(values_only=True)], None
            finally:
                book.close()
        else:
            xls = xlrd.open_workbook(file_contents=content)
            sheet = xls.sheet_by_index(0)
            rows, datemode = [sheet.row_values(r) for r in range(sheet.nrows)], xls.datemode
    except Exception as e:  # xlrd и openpyxl бросают на битых файлах самые разные исключения
        raise ParseError(UNREADABLE) from e
    return [row + [""] * (COLUMNS - len(row)) for row in rows], datemode


def parse_visit(content: bytes) -> ParsedVisit:
    rows, datemode = _rows(content)

    head: dict[str, object] = {}
    i = 0
    while i < len(rows) and _text(rows[i][0]) != ITEMS_HEADER:
        key = _text(rows[i][0])
        if key:
            head[key] = rows[i][1]
        i += 1

    missing = [k for k in ("№", "Дата визита", "Фамилия", "Имя") if not _text(head.get(k))]
    if missing:
        raise ParseError(f"В карточке нет обязательных полей: {', '.join(missing)}")

    sex_raw = (_text(head.get("Пол")) or "").lower()
    visit = ParsedVisit(
        number=int(_num(head["№"])),
        visit_date=_date(head["Дата визита"], datemode),
        last_name=_text(head["Фамилия"]),
        first_name=_text(head["Имя"]),
        sex=SEX_MAP.get(sex_raw[:3]),
        author=person_name(_text(head.get("Автор"))),
        comment=_text(head.get("Комментарий")),
    )
    for row in rows[i + 1:]:
        name = _text(row[0])
        if not name:
            continue
        visit.items.append(ParsedItem(
            service=name,
            doctor=person_name(_text(row[1])),
            qty=_num(row[2]) if row[2] not in ("", None) else 1.0,
            price=_num(row[3]),
            amount=_num(row[4]),
        ))
    return visit
