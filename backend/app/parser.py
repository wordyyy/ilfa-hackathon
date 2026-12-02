"""Разбор .xls-карточки визита из информационной системы клиники.

Структура файла: сверху пары «ключ — значение» (№, Дата визита, Фамилия, Имя,
Пол, Автор, Комментарий…), затем строка-заголовок «Наименование | Врач |
Количество | Цена | Сумма» и под ней услуги визита (их может не быть).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime

import xlrd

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


def _date(value, book: xlrd.Book) -> date:
    if isinstance(value, float):  # дата, сохранённая как число Excel
        return xlrd.xldate_as_datetime(value, book.datemode).date()
    s = str(value).strip()
    for fmt in ("%d.%m.%Y", "%d.%m.%Y %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            pass
    raise ParseError(f"Не удалось разобрать дату визита: {s!r}")


def parse_visit(content: bytes) -> ParsedVisit:
    try:
        book = xlrd.open_workbook(file_contents=content)
    except Exception as e:  # xlrd бросает разные исключения на битых файлах
        raise ParseError(f"Файл не читается как .xls: {e}") from e
    sheet = book.sheet_by_index(0)
    rows = [sheet.row_values(r) for r in range(sheet.nrows)]

    head: dict[str, object] = {}
    i = 0
    while i < len(rows) and _text(rows[i][0]) != ITEMS_HEADER:
        key = _text(rows[i][0])
        if key and len(rows[i]) > 1:
            head[key] = rows[i][1]
        i += 1

    missing = [k for k in ("№", "Дата визита", "Фамилия", "Имя") if not _text(head.get(k))]
    if missing:
        raise ParseError(f"В карточке нет обязательных полей: {', '.join(missing)}")

    sex_raw = (_text(head.get("Пол")) or "").lower()
    visit = ParsedVisit(
        number=int(_num(head["№"])),
        visit_date=_date(head["Дата визита"], book),
        last_name=_text(head["Фамилия"]),
        first_name=_text(head["Имя"]),
        sex=SEX_MAP.get(sex_raw[:3]),
        author=person_name(_text(head.get("Автор"))),
        comment=_text(head.get("Комментарий")),
    )
    for row in rows[i + 1:]:
        row = list(row) + [""] * (5 - len(row))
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
