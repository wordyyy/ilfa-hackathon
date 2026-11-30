"""Направление лечения по названию услуги (ключевые слова прайса клиники)."""

from __future__ import annotations

import re

# Порядок важен: побеждает первое совпадение.
_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("hygiene", re.compile(r"гигиен|чистк|air ?flow|фторир|герметизац")),
    ("ortho", re.compile(r"ортодонт|брекет|элайнер|аппарат|ретейнер|миниимплант|bioray|капп")),
    ("implant", re.compile(r"имплант")),
    ("bone", re.compile(r"синус|костн|мембран")),
    ("prosthetics", re.compile(r"коронк|винир|вкладк|протез|абатмент")),
    ("surgery", re.compile(r"удален|кюретаж|швов|уздечк")),
    ("therapy", re.compile(r"кариес|пульпит|пломб|канал|эндо|реставрац|препарирован")),
    ("diagnostics", re.compile(r"томограф|рентген|сканирован|диагност|при[её]м|консультац|осмотр")),
]
CATEGORIES: tuple[str, ...] = tuple(c for c, _ in _RULES) + ("other",)
_CHILD = re.compile(r"молочн|детск|прикус|до 6 лет|с 6 до 12")
_IMPLANT_INSTALL = re.compile(r"установка имплантат")


def classify(service: str) -> str:
    s = service.lower()
    for category, pattern in _RULES:
        if pattern.search(s):
            return category
    return "other"


def is_child_service(service: str) -> bool:
    return bool(_CHILD.search(service.lower()))


def is_implant_install(service: str) -> bool:
    return bool(_IMPLANT_INSTALL.search(service.lower()))

CATEGORY_TITLES = {
    "hygiene": "Гигиена", "ortho": "Ортодонтия", "implant": "Имплантация", "bone": "Костная пластика",
    "prosthetics": "Протезирование", "surgery": "Хирургия", "therapy": "Лечение зубов",
    "diagnostics": "Осмотр и диагностика", "other": "Другие услуги",
}
