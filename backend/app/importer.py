"""Загрузка карточек визитов в базу: отдельные .xls / .xlsx, zip-архивы или папка."""

from __future__ import annotations

import io
import zipfile
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Iterator
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import CommentSegmentation, Patient, Visit, VisitItem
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


Card = tuple[str, bytes | ParseError]  # имя файла и содержимое — или причина, по которой его не удалось достать


def iter_cards(name: str, content: bytes) -> Iterator[Card]:
    """Раскрывает zip-архивы; отдаёт пары (имя файла, содержимое карточки).

    Битый архив или файл в нём не роняет загрузку: вместо содержимого отдаётся ParseError, он попадёт в отчёт.
    """
    if name.lower().endswith(".zip"):
        try:
            # имена без флага UTF-8 (архивы из проводника Windows) записаны в cp866, а не в cp437
            z = zipfile.ZipFile(io.BytesIO(content), metadata_encoding="cp866")
        except Exception:
            yield name, ParseError("Архив повреждён или защищён паролем")
            return
        with z:
            for info in z.infolist():
                if info.is_dir() or "__MACOSX/" in info.filename or not is_card(info.filename):
                    continue
                base = Path(info.filename).name
                try:
                    yield base, z.read(info)
                except Exception:  # ошибка контрольной суммы, пароль, неизвестное сжатие
                    yield base, ParseError("Файл в архиве повреждён или защищён паролем")
    elif is_card(name):
        yield name, content


def iter_dir(path: Path) -> Iterator[Card]:
    for f in sorted(path.rglob("*")):
        if f.is_file() and (is_card(f.name) or f.suffix.lower() == ".zip"):
            yield from iter_cards(f.name, f.read_bytes())


def _upsert(
    session: Session, pv: ParsedVisit, patients: dict, visits: dict, report: ImportReport, filename: str,
) -> Visit | None:
    key = (pv.last_name, pv.first_name)
    visit = visits.get(pv.number)
    if visit is not None and (visit.patient.last_name, visit.patient.first_name) != key:
        visit.identity_review = "patient_name_changed"
        report.errors.append({"file": filename, "error": f"Визит № {pv.number} требует сверки пациента"})
        return visit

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
    return visit


def _queue_comment_analysis(session: Session, changed: dict[Patient, list[Visit]]) -> None:
    if not changed:
        return
    session.flush()
    jobs = {job.patient_id: job for job in session.scalars(select(CommentSegmentation))}
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    for patient, visits in changed.items():
        focus = max(
            (visit for visit in visits if visit.comment),
            key=lambda visit: (visit.visit_date, visit.number), default=None,
        )
        job = jobs.get(patient.id)
        if job is None:
            job = CommentSegmentation(patient_id=patient.id)
            session.add(job)
        job.revision = uuid4().hex
        job.visit_number = focus.number if focus else None
        job.next_attempt_at = now
        job.checked_through = None
        job.segment = None


def import_files(session: Session, files: Iterable[Card]) -> ImportReport:
    report = ImportReport()
    patients = {(p.last_name, p.first_name): p for p in session.scalars(select(Patient))}
    visits = {v.number: v for v in session.scalars(select(Visit))}
    changed: dict[Patient, list[Visit]] = {}
    for name, content in files:
        report.files += 1
        try:
            if isinstance(content, ParseError):
                raise content
            pv = parse_visit(content)
        except ParseError as e:
            report.errors.append({"file": name, "error": str(e)})
            continue
        except Exception:
            # текст в числовой ячейке («1 шт» в количестве) и прочие сюрпризы: один файл не должен ронять всю загрузку.
            # Само исключение в отчёт не кладём — в нём содержимое ячейки
            report.errors.append({"file": name, "error": "Не удалось разобрать карточку: неожиданное значение в ячейке"})
            continue
        visit = _upsert(session, pv, patients, visits, report, name)
        if visit is not None:
            changed.setdefault(visit.patient, []).append(visit)
        if report.files % 500 == 0:
            session.flush()
    _queue_comment_analysis(session, changed)
    session.commit()
    return report
