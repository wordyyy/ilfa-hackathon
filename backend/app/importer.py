"""Загрузка карточек визитов в базу: отдельные .xls, zip-архивы или папка."""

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


def iter_xls(name: str, content: bytes) -> Iterator[tuple[str, bytes]]:
    """Раскрывает zip-архивы; отдаёт пары (имя файла, содержимое .xls)."""
    if name.lower().endswith(".zip"):
        with zipfile.ZipFile(io.BytesIO(content)) as z:
            for info in z.infolist():
                if not info.is_dir() and info.filename.lower().endswith(".xls"):
                    yield Path(info.filename).name, z.read(info)
    elif name.lower().endswith(".xls"):
        yield name, content


def iter_dir(path: Path) -> Iterator[tuple[str, bytes]]:
    for f in sorted(path.rglob("*")):
        if f.is_file() and f.suffix.lower() in (".xls", ".zip"):
            yield from iter_xls(f.name, f.read_bytes())


def _upsert(session: Session, pv: ParsedVisit, patients: dict, visits: dict, report: ImportReport, filename: str) -> None:
    key = (pv.last_name, pv.first_name)
    visit = visits.get(pv.number)
    if visit is not None and (visit.patient.last_name, visit.patient.first_name) != key:
        visit.identity_review = "patient_name_changed"
        report.errors.append({"file": filename, "error": f"Визит № {pv.number} требует сверки пациента"})
        return

    patient = patients.get(key)
    if patient is None:
        patient = Patient(last_name=pv.last_name, first_name=pv.first_name, sex=pv.sex)
        session.add(patient)
        patients[key] = patient
        report.new_patients += 1
    elif pv.sex and not patient.sex:
        patient.sex = pv.sex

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
        _upsert(session, pv, patients, visits, report, name)
        if report.files % 500 == 0:
            session.flush()
    session.commit()
    return report
