"""Материалы для презентации: графики PNG и сводка Markdown по реальным данным базы.

  uv run python -m app.cli report            # → data/report/
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path

import matplotlib

matplotlib.use("Agg")  # без окна: рисуем сразу в файлы

import matplotlib.pyplot as plt  # noqa: E402
from sqlalchemy import func, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from .db import Visit, VisitItem  # noqa: E402
from .economics import DEFAULT_ASSUMPTIONS, economics_base, forecast, month_closed  # noqa: E402
from .profiles import compute_profiles  # noqa: E402
from .segments import SEGMENTS  # noqa: E402

BRAND, ACCENT, INK, MUTED, GRID = "#8b6a4a", "#f43f5e", "#1c1917", "#78716c", "#e7e5e4"  # палитра клиники
MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"]
FILES = ["01-revenue-by-month.png", "02-visits-per-patient.png", "03-top-services.png",
         "04-return-segments.png", "05-return-forecast.png", "summary.md"]
BUCKETS = [("1", 1, 1), ("2", 2, 2), ("3–5", 3, 5), ("6–10", 6, 10), ("11+", 11, 10 ** 9)]


def rub(v: float) -> str:
    return f"{v:,.0f}".replace(",", " ") + " ₽"


def money_short(v: float) -> str:
    if v >= 1e6:
        return f"{v / 1e6:.1f}".replace(".", ",") + " млн ₽"
    return f"{v / 1e3:.0f} тыс. ₽"


def num(v: float) -> str:
    return f"{v:,.0f}".replace(",", " ")


def dec(v: float) -> str:
    return f"{v:.1f}".replace(".", ",")


def pct(v: float) -> str:
    return f"{v * 100:.0f} %"


def _short(text: str, limit: int = 55) -> str:
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _style(ax, title: str) -> None:
    ax.set_title(title, loc="left", fontsize=14, fontweight="bold", color=INK, pad=12)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color(GRID)
    ax.tick_params(colors=MUTED, labelsize=10)


def _save(fig, path: Path) -> None:
    fig.tight_layout()
    fig.savefig(path, dpi=160, facecolor="white")
    plt.close(fig)


def _barh(path: Path, title: str, labels: list[str], values: list[float], fmt) -> None:
    """Горизонтальные столбцы, первый элемент сверху; позиции числовые, чтобы одинаковые подписи не слипались."""
    fig, ax = plt.subplots(figsize=(11, 0.5 * max(len(labels), 1) + 1.4))
    pos = list(range(len(labels)))[::-1]
    ax.barh(pos, values, color=BRAND, height=0.6)
    ax.set_yticks(pos, labels)
    top = max(values, default=0) or 1
    for p, v in zip(pos, values):
        ax.text(v + top * 0.01, p, fmt(v), va="center", fontsize=10, color=INK)
    ax.set_xlim(0, top * 1.25)
    ax.xaxis.set_visible(False)
    _style(ax, title)
    ax.spines["bottom"].set_visible(False)
    _save(fig, path)


def build_report(session: Session, out: Path) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    month = func.strftime("%Y-%m", Visit.visit_date)
    by_month = session.execute(
        select(month, func.coalesce(func.sum(VisitItem.amount), 0))
        .outerjoin(VisitItem, VisitItem.visit_id == Visit.id).group_by(month).order_by(month)).all()
    top_services = session.execute(
        select(VisitItem.service, func.sum(VisitItem.amount))
        .group_by(VisitItem.service).order_by(func.sum(VisitItem.amount).desc()).limit(10)).all()
    base = economics_base(session)
    if by_month and not month_closed(base["as_of"]):
        by_month = by_month[:-1]  # незаконченный месяц на графике выглядел бы обвалом выручки
    profiles = list(compute_profiles(session).values())
    patients, visits = len(profiles), sum(p.visits for p in profiles)
    revenue = sum(p.ltv for p in profiles)
    ltvs = sorted((p.ltv for p in profiles), reverse=True)

    def top_share(frac: float) -> float:
        return sum(ltvs[: max(1, round(len(ltvs) * frac))]) / revenue if revenue else 0.0

    bucket_counts = [sum(1 for p in profiles if lo <= p.visits <= hi) for _, lo, hi in BUCKETS]
    seg_counts = Counter(p.segment for p in profiles if p.segment)
    fc = forecast(base)

    # 1. Выручка по месяцам
    fig, ax = plt.subplots(figsize=(11, 4.6))
    ax.bar([f"{MONTHS[int(m[5:7]) - 1]} {m[2:4]}" for m, _ in by_month], [r / 1e6 for _, r in by_month],
           color=BRAND, width=0.65)
    ax.set_ylabel("млн ₽", color=MUTED)
    ax.yaxis.grid(True, color=GRID)
    ax.set_axisbelow(True)
    _style(ax, "Выручка по месяцам")
    _save(fig, out / FILES[0])

    # 2. Сколько раз приходят пациенты
    fig, ax = plt.subplots(figsize=(8, 4.4))
    ax.bar([b for b, _, _ in BUCKETS], bucket_counts, color=[ACCENT] + [BRAND] * (len(BUCKETS) - 1), width=0.6)
    for i, v in enumerate(bucket_counts):
        ax.text(i, v, f"{v}", ha="center", va="bottom", fontsize=10, color=INK)
    ax.set_xlabel("визитов за период", color=MUTED)
    ax.set_ylabel("пациентов", color=MUTED)
    _style(ax, "Сколько раз приходят пациенты")
    _save(fig, out / FILES[1])

    # 3–5. Услуги, поводы, прогноз
    _barh(out / FILES[2], "Топ-10 услуг по выручке",
          [_short(s) for s, _ in top_services], [float(v) for _, v in top_services], money_short)
    seg_items = [(SEGMENTS[c].title, seg_counts[c]) for c in SEGMENTS if seg_counts[c]]
    _barh(out / FILES[3], "Поводы для возврата: пациентов во всей базе",
          [t for t, _ in seg_items], [float(v) for _, v in seg_items], lambda v: f"{v:.0f}")
    _barh(out / FILES[4], "Прогноз выручки от одной волны контактов",
          [r["title"] for r in fc["rows"]], [r["revenue"] for r in fc["rows"]], money_short)

    a = DEFAULT_ASSUMPTIONS
    single = bucket_counts[0]
    lines = [
        "# Ильфа: цифры для презентации", "",
        f"_Данные по {base['as_of']:%d.%m.%Y} включительно. Собрано командой `app.cli report` из базы CRM._", "",
        "## База пациентов", "",
        "| Показатель | Значение |", "|---|---|",
        f"| Пациентов | {patients:,} |".replace(",", " "),
        f"| Визитов | {visits:,} |".replace(",", " "),
        f"| Выручка за период | {rub(revenue)} |",
        f"| Средний LTV | {rub(revenue / patients) if patients else '—'} |",
        f"| Пришли один раз | {single} ({pct(single / patients) if patients else '—'}) |",
        f"| Доля выручки топ-10 % пациентов | {pct(top_share(0.1))} |",
        f"| Доля выручки топ-20 % пациентов | {pct(top_share(0.2))} |", "",
        "## Поводы для возврата и прогноз одной волны", "",
        "| Повод | Пациентов | Средний чек | Конверсия (допущение) | Вернутся | Выручка |",
        "|---|---:|---:|---:|---:|---:|",
        *[f"| {r['title']} | {r['count']} | {rub(r['avg_check'])} | {pct(r['conversion'])} | {r['returned']} | "
          f"{rub(r['revenue'])} |" for r in fc["rows"]],
        f"| **Итого** | **{num(fc['patients'])}** | | | **{num(fc['returned'])}** | **{rub(fc['revenue'])}** |", "",
        f"- Ожидаемая выручка: **{rub(fc['revenue'])}** — {pct(fc['uplift'])} к среднему месяцу клиники "
        f"({rub(base['monthly_revenue'])}).",
        f"- Затраты на волну: {rub(fc['cost'])} — {a.minutes_per_contact:g} мин администратора на контакт "
        f"по {rub(a.hourly_cost)}/ч плюс {rub(a.fixed_cost)} постоянных расходов.",
        f"- Прибыль при марже {pct(a.margin)}: **{rub(fc['profit'])}**, окупаемость **×{dec(fc['roi'])}**.",
        "- Конверсии — стартовые допущения; через месяц работы их заменит фактическая доля вернувшихся из журнала.", "",
        "## Графики", "",
        "| Файл | Что показывает |", "|---|---|",
        f"| `{FILES[0]}` | Выручка клиники по закончившимся месяцам |",
        f"| `{FILES[1]}` | Сколько раз приходят пациенты; красным — пришедшие один раз |",
        f"| `{FILES[2]}` | Самые прибыльные услуги |",
        f"| `{FILES[3]}` | Сколько пациентов по каждому поводу во всей базе (очередь в CRM меньше: без тех, кому уже написали или отложили) |",
        f"| `{FILES[4]}` | Ожидаемая выручка от одной волны контактов по поводам |", "",
    ]
    (out / FILES[5]).write_text("\n".join(lines), encoding="utf-8")
    return {"patients": patients, "visits": visits, "revenue": revenue, "files": FILES,
            "months": [m for m, _ in by_month]}
