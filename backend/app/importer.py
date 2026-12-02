"""Загрузка карточек визитов в базу: отдельные .xls / .xlsx, zip-архивы или папка."""

from __future__ import annotations

import io
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable, Iterator

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import Patient, Visit, VisitItem
from .parser import ParsedVisit, ParseError, parse_visit


@dataclass
class ImportReport:
    files: int = 0
    created: int = 0
    updated: int = 0
    new_patients: int = 0
    errors: list[dict] = field(default_factory=list)


CARD_SUFFIXES = (".xls", ".xlsx")


def is_card(name: str) -> bool:
    """Карточка визита — .xls или .xlsx, но не служебные файлы: ._* (macOS) и ~$* (Excel, пока файл открыт)."""
    base = Path(name).name
    return base.lower().endswith(CARD_SUFFIXES) and not base.startswith(("._", "~$"))


def iter_cards(name: str, content: bytes) -> Iterator[tuple[str, bytes]]:
    """Раскрывает zip-архивы; отдаёт пары (имя файла, содержимое карточки)."""
    if name.lower().endswith(".zip"):
        try:
            z = zipfile.ZipFile(io.BytesIO(content))
        except zipfile.BadZipFile:
            yield name, content  # битый архив попадёт в отчёт об ошибках разбора, а не уронит всю загрузку
            return
        with z:
            for info in z.infolist():
                if not info.is_dir() and "__MACOSX/" not in info.filename and is_card(info.filename):
                    yield Path(info.filename).name, z.read(info)
    elif is_card(name):
        yield name, content


def iter_dir(path: Path) -> Iterator[tuple[str, bytes]]:
    for f in sorted(path.rglob("*")):
        if f.is_file() and (is_card(f.name) or f.suffix.lower() == ".zip"):
            yield from iter_cards(f.name, f.read_bytes())


def _upsert(session: Session, pv: ParsedVisit, patients: dict, visits: dict, report: ImportReport) -> None:
    key = (pv.last_name, pv.first_name)
    patient = patients.get(key)
    if patient is None:
        patient = Patient(last_name=pv.last_name, first_name=pv.first_name, sex=pv.sex)
        session.add(patient)
        patients[key] = patient
        report.new_patients += 1
    elif pv.sex and not patient.sex:
        patient.sex = pv.sex

    visit = visits.get(pv.number)
    if visit is None:
        visit = Visit(number=pv.number)
        session.add(visit)
        visits[pv.number] = visit
        report.created += 1
    else:
        visit.items.clear()
        report.updated += 1
    visit.patient = patient
    visit.visit_date = pv.visit_date
    visit.author = pv.author
    visit.comment = pv.comment
    visit.sex = pv.sex
    visit.items = [VisitItem(service=i.service, doctor=i.doctor, qty=i.qty,
                             price=i.price, amount=i.amount) for i in pv.items]


def import_files(session: Session, files: Iterable[tuple[str, bytes]]) -> ImportReport:
    report = ImportReport()
    patients = {(p.last_name, p.first_name): p for p in session.scalars(select(Patient))}
    visits = {v.number: v for v in session.scalars(select(Visit))}
    for name, content in files:
        report.files += 1
        try:
            pv = parse_visit(content)
        except ParseError as e:
            report.errors.append({"file": name, "error": str(e)})
            continue
        _upsert(session, pv, patients, visits, report)
        if report.files % 500 == 0:
            session.flush()
    session.commit()
    return report
