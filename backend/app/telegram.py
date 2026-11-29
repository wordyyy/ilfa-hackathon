"""Демо-отправка: сообщение уходит в тестовый чат Telegram (боту нельзя писать по номеру телефона)."""

import os

import httpx


class TelegramError(RuntimeError):
    pass


def configured() -> bool:
    return bool(os.environ.get("TELEGRAM_BOT_TOKEN") and os.environ.get("TELEGRAM_CHAT_ID"))


def send(text: str) -> None:
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if not (token and chat):
        raise TelegramError("Telegram не настроен: задайте TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID")
    try:
        r = httpx.post(f"https://api.telegram.org/bot{token}/sendMessage",
                       json={"chat_id": chat, "text": text}, timeout=10)
    except httpx.HTTPError as e:
        raise TelegramError(f"Telegram недоступен: {e.__class__.__name__}") from e
    try:
        ok = r.status_code == 200 and bool(r.json().get("ok"))
    except ValueError:
        ok = False
    if not ok:
        raise TelegramError(f"Telegram ответил {r.status_code}: {r.text[:200]}")
