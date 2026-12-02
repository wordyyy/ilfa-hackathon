"""Группы услуг для сравнения врачей и связок «первая услуга → следующая».

Группы — как в сводке аналитиков клиники: врач сравнивается с коллегами внутри своей группы
(хирурги — по удалениям и имплантации, ортодонты — по первичным консультациям и плановым коррекциям).
Правила подобраны по названиям услуг прайса; порядок важен — побеждает первое совпадение.
"""

from __future__ import annotations

import re

ALL = "all"
GROUP_TITLES: dict[str, str] = {
    ALL: "Все услуги",
    "consultation": "Консультация",
    "ortho_consult": "Первичная консультация ортодонта",
    "diagnostics": "Диагностика",
    "hygiene": "Гигиена",
    "prevention": "Профилактика без гигиены",
    "caries": "Кариес",
    "endo": "Эндодонтия",
    "prosthetics": "Протезирование",
    "ortho": "Ортодонтия",
    "ortho_plan": "Плановая коррекция",
    "extraction": "Удаление зуба",
    "implant": "Имплантация",
    "implant_install": "Установка имплантата",
    "postop": "Послеоперационный уход",
}
# Подгруппа входит и в свою группу: плановая коррекция — это тоже ортодонтия
PARENT = {"ortho_plan": "ortho", "ortho_consult": "consultation", "implant_install": "implant"}

_SKIP = re.compile(r"диагностическое препарирование")  # этап лечения, а не диагностика
_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("postop", re.compile(r"кюретаж|швов")),
    ("extraction", re.compile(r"удаление .*зуб|хирургическое удаление")),
    ("ortho_plan", re.compile(r"ортодонтическая коррекция|плановое посещение|плановые приемы|плановая коррекция")),
    ("ortho_consult", re.compile(r"при[её]м \(.*ортодонт")),
    ("hygiene", re.compile(r"профессиональная гигиена")),
    ("prevention", re.compile(r"герметизац|фторир|реминерал|серебрен")),
    ("implant_install", re.compile(r"установка имплантата")),
    ("prosthetics", re.compile(r"снятие коронки")),
    ("ortho", re.compile(r"ортодонт|брекет|элайнер|аппарат|ретейнер|миниимплант|капп")),
    ("implant", re.compile(r"имплант|формировател")),
    ("endo", re.compile(r"эндодонтическ|перелечивание|пульпит")),
    ("prosthetics", re.compile(r"коронк|винир|вкладк|протез|абатмент|оттиск|одонтопрепар|моделирован|фиксация реставрац")),
    ("caries", re.compile(r"кариес")),
    ("consultation", re.compile(r"при[её]м|консультац|осмотр")),
    ("diagnostics", re.compile(r"томограф|рентген|сканирован|диагност|пантом|\bкт\b|аксиограф|чекап")),
]


MAIN_GROUPS: tuple[str, ...] = tuple(code for code in GROUP_TITLES if code != ALL and code not in PARENT)


def groups_of(service: str) -> tuple[str, ...]:
    """Группы услуги: подгруппа (если есть) и её группа. Пусто — услуга вне групп (анестезия, изоляция, товары)."""
    s = service.lower()
    if _SKIP.search(s):
        return ()
    for code, pattern in _RULES:
        if pattern.search(s):
            return (code, PARENT[code]) if code in PARENT else (code,)
    return ()


def main_group(service: str) -> str | None:
    """Группа верхнего уровня — для связок услуг."""
    found = groups_of(service)
    return found[-1] if found else None
