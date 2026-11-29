"""«Сегодня» в часовом поясе клиники: сервер (например, Docker) может жить в UTC."""

import os
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def clinic_today() -> date:
    return _utcnow().astimezone(ZoneInfo(os.environ.get("ILFA_TZ", "Europe/Moscow"))).date()
