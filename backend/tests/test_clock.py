from datetime import datetime, timezone

from app import clock


def test_clinic_today_uses_clinic_timezone(monkeypatch):
    monkeypatch.setenv("ILFA_TZ", "Europe/Moscow")
    # 22:30 UTC 5 декабря — в Москве уже 6 декабря
    monkeypatch.setattr(clock, "_utcnow", lambda: datetime(2026, 12, 5, 22, 30, tzinfo=timezone.utc))
    assert clock.clinic_today().isoformat() == "2026-12-06"
