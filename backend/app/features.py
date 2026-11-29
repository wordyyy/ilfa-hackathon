"""Датасет для обучения модели: признаки пациента на дату среза и отметка возврата.

Признаки считаются только по визитам до среза включительно — модель не видит будущего.
Метка `returned_<N>d` — был ли визит в течение N дней после среза.
"""

from __future__ import annotations

import csv
from datetime import date, timedelta
from pathlib import Path

from sqlalchemy.orm import Session

from .profiles import as_of, load_histories
from .segments import History, build_profile

CATEGORIES = ["hygiene", "ortho", "implant", "bone", "prosthetics", "surgery", "therapy", "diagnostics", "other"]


def _vip_threshold(ltvs: list[float]) -> float:
    paid = sorted(v for v in ltvs if v > 0)
    return paid[min(len(paid) - 1, int(len(paid) * 0.9))] if paid else float("inf")


def build_dataset(session: Session, cutoff: date | None = None, horizon: int = 90) -> list[dict]:
    histories = load_histories(session)
    cutoff = cutoff or as_of(session) - timedelta(days=horizon)
    end = cutoff + timedelta(days=horizon)
    pairs = []
    for h in histories:
        before = [v for v in h.visits if v.visit_date <= cutoff]
        if before:
            pairs.append((h, History(h.patient_id, h.sex, before)))
    vip = _vip_threshold([sum(i.amount for v in past.visits for i in v.items) for _, past in pairs])

    rows = []
    for full, past in pairs:
        p = build_profile(past, cutoff, vip)
        future = [v.visit_date for v in full.visits if cutoff < v.visit_date <= end]
        row = {
            "patient_id": p.patient_id, "cutoff": cutoff.isoformat(), "sex": p.sex or "",
            "is_child": int(p.is_child), "is_vip": int(p.is_vip), "visits": p.visits, "paid_visits": p.paid_visits,
            "ltv": round(p.ltv, 2), "days_since_last": p.days_since_last,
            "segment": p.segment or "", "segments": ";".join(t.code for t in p.triggers),
        }
        row.update({f"cat_{c}": int(c in p.categories) for c in CATEGORIES})
        row[f"returned_{horizon}d"] = int(bool(future))
        row["days_to_next_visit"] = (future[0] - cutoff).days if future else ""
        rows.append(row)
    return rows


def write_csv(rows: list[dict], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]) if rows else ["patient_id"])
        writer.writeheader()
        writer.writerows(rows)
