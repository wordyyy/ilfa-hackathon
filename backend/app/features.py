"""Датасет для обучения модели: признаки пациента на дату среза и отметка возврата.

Признаки считаются только по визитам до среза включительно — модель не видит будущего.
Метки: `returned_<N>d` — любой визит в течение N дней после среза,
`returned_paid_<N>d` — визит с оплаченными услугами (без бесплатных осмотров и снятия швов).
Пол берётся только из карточек визитов до среза: в карточке пациента он может быть заполнен по будущему визиту.
"""

from __future__ import annotations

import csv
from datetime import date, timedelta
from pathlib import Path

from sqlalchemy.orm import Session

from .catalog import CATEGORIES
from .profiles import as_of, load_histories
from .segments import History, build_profile


def _vip_threshold(ltvs: list[float]) -> float:
    paid = sorted(v for v in ltvs if v > 0)
    return paid[min(len(paid) - 1, int(len(paid) * 0.9))] if paid else float("inf")


def build_dataset(session: Session, cutoff: date | None = None, horizon: int = 90) -> list[dict]:
    if horizon < 1:
        raise ValueError("Горизонт должен быть не меньше 1 дня")
    last = as_of(session)
    cutoff = cutoff or last - timedelta(days=horizon)
    end = cutoff + timedelta(days=horizon)
    if end > last:
        raise ValueError(f"Окно метки {cutoff}…{end} заканчивается позже последней даты в данных ({last}): "
                         f"тех, кто ещё придёт, ошибочно пометим как не вернувшихся. Возьмите срез не позже "
                         f"{last - timedelta(days=horizon)}")
    histories = load_histories(session)
    pairs = []
    for h in histories:
        before = [v for v in h.visits if v.visit_date <= cutoff]
        if before:
            pairs.append((h, History(h.patient_id, h.sex, before)))
    vip = _vip_threshold([sum(i.amount for v in past.visits for i in v.items) for _, past in pairs])

    rows = []
    for full, past in pairs:
        p = build_profile(past, cutoff, vip)
        future = [v for v in full.visits if cutoff < v.visit_date <= end]
        paid_future = [v for v in future if sum(i.amount for i in v.items) > 0]
        row = {
            "patient_id": p.patient_id, "cutoff": cutoff.isoformat(),
            "sex": next((v.sex for v in past.visits if v.sex), ""),
            "is_child": int(p.is_child), "is_vip": int(p.is_vip), "visits": p.visits, "paid_visits": p.paid_visits,
            "ltv": round(p.ltv, 2), "days_since_last": p.days_since_last,
            "rfm": p.rfm, "segment": p.segment or "", "segments": ";".join(t.code for t in p.triggers),
        }
        row.update({f"cat_{c}": int(c in p.categories) for c in CATEGORIES})
        row[f"returned_{horizon}d"] = int(bool(future))
        row[f"returned_paid_{horizon}d"] = int(bool(paid_future))
        row["days_to_next_visit"] = (future[0].visit_date - cutoff).days if future else ""
        rows.append(row)
    return rows


def write_csv(rows: list[dict], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]) if rows else ["patient_id"])
        writer.writeheader()
        writer.writerows(rows)
