"""Подстановки в шаблоны сообщений: {имя}, {врач}, {давность}…"""

from __future__ import annotations

import re

from .segments import Profile, Trigger

CLINIC = "Ильфа"
PLACEHOLDERS = {
    "имя": "Имя пациента",
    "фамилия": "Фамилия пациента",
    "врач": "Лечащий врач (имя и отчество)",
    "давность": "Сколько прошло с повода",
    "услуга": "Главная услуга последнего визита",
    "клиника": "Название клиники",
}
_PLACEHOLDER = re.compile(r"\{([^{}]+)\}")


def plural(n: int, one: str, few: str, many: str) -> str:
    m10, m100 = n % 10, n % 100
    if m10 == 1 and m100 != 11:
        return one
    if 2 <= m10 <= 4 and not 12 <= m100 <= 14:
        return few
    return many


def human_period(days: int) -> str:
    if days < 14:
        return f"{days} {plural(days, 'день', 'дня', 'дней')}"
    if days < 60:
        weeks = days // 7
        return f"{weeks} {plural(weeks, 'неделя', 'недели', 'недель')}"
    if days < 365:
        months = round(days / 30.4)
        return f"{months} {plural(months, 'месяц', 'месяца', 'месяцев')}"
    return "больше года"


def doctor_display(name: str | None) -> str:
    if not name:
        return "ваш врач"
    if name.isupper():
        name = name.title()
    parts = name.split()
    return " ".join(parts[1:]) if len(parts) >= 3 else name


def context_for(first_name: str, last_name: str, profile: Profile, trigger: Trigger | None) -> dict[str, str]:
    return {
        "имя": first_name,
        "фамилия": last_name,
        "врач": doctor_display(profile.main_doctor),
        "давность": human_period(trigger.days if trigger else profile.days_since_last),
        "услуга": profile.key_service or "лечение",
        "клиника": CLINIC,
    }


def render(body: str, ctx: dict[str, str]) -> str:
    return _PLACEHOLDER.sub(lambda m: ctx.get(m.group(1).strip(), m.group(0)), body)
