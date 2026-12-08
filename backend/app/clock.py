"""«Сегодня» в часовом поясе клиники: сервер (например, Docker) может жить в UTC."""

import os
from datetime import date, datetime, time, timezone
from zoneinfo import ZoneInfo


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def clinic_tz() -> ZoneInfo:
    return ZoneInfo(os.environ.get("ILFA_TZ", "Europe/Moscow"))


def clinic_today() -> date:
    return _utcnow().astimezone(clinic_tz()).date()


def day_start_utc() -> datetime:
    """Начало сегодняшнего дня клиники в UTC без зоны — так в базе хранится время отметок."""
    return datetime.combine(clinic_today(), time.min, clinic_tz()).astimezone(timezone.utc).replace(tzinfo=None)


def local_date(utc_naive: datetime) -> date:
    """День клиники для времени из базы (там UTC без зоны), а не день сервера."""
    return utc_naive.replace(tzinfo=timezone.utc).astimezone(clinic_tz()).date()
