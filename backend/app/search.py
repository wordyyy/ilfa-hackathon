"""Поиск пациента так, как его набирает менеджер: любой регистр, ё/е, начала слов в любом порядке, телефон в любой записи.

SQLite не приводит кириллицу к нижнему регистру (LOWER/ILIKE работают только с латиницей), поэтому сравнение
идёт в Python по компактной выборке «id, фамилия, имя, телефон» — для нескольких тысяч пациентов это миллисекунды.
"""

from __future__ import annotations

import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import Patient

PHONE_CHARS = re.compile(r"^[\d\s()+\-]+$")
NAME_HYPHENS = re.compile(r"[-‐‑–—]")


def fold(text: str | None) -> str:
    return (text or "").casefold().replace("ё", "е")


def _name_words(text: str) -> list[str]:
    return NAME_HYPHENS.sub(" ", fold(text)).split()


def phone_digits(text: str | None) -> str:
    """Цифры телефона без кода страны: «8 916 123-45-67» и «+7 916 1234567» дают «9161234567»."""
    digits = re.sub(r"\D", "", text or "")
    return digits[1:] if len(digits) == 11 and digits[0] in "78" else digits


def matching_ids(session: Session, q: str) -> list[int]:
    words = _name_words(q)
    if not words:
        return []
    query_digits = phone_digits(q)
    by_phone = PHONE_CHARS.match(q.strip()) is not None and len(query_digits) >= 3
    found = []
    for pid, last, first, phone in session.execute(
            select(Patient.id, Patient.last_name, Patient.first_name, Patient.phone)):
        if by_phone:
            own = phone_digits(phone)
            # «+7 916 123» и «8916123» — начало номера с кодом страны, поэтому сравниваем и с 7…/8…
            if own and any(query_digits in form for form in (own, "7" + own, "8" + own)):
                found.append(pid)
        else:
            tokens = _name_words(f"{last} {first}")
            if all(any(t.startswith(w) for t in tokens) for w in words):  # каждое слово — начало фамилии или имени
                found.append(pid)
    return found
