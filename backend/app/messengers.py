"""Сообщения пациентам через ботов Telegram и MAX.

Бот не может написать человеку по номеру телефона. Поэтому пациент один раз открывает ссылку-приглашение
из своей карточки и нажимает «Старт»: бот получает метку из ссылки, а CRM запоминает его чат.
Дальше сообщения из карточки уходят пациенту лично. Команда /stop отписывает.

Ссылки «открыть в WhatsApp / Telegram по номеру» собирает интерфейс: там сообщение отправляет администратор.
"""

from __future__ import annotations

import asyncio
import logging
import os
import secrets
import ssl
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from typing import Literal

import certifi
import httpx
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .db import Patient, SessionLocal

TELEGRAM_API = "https://api.telegram.org"
# MAX просит ботов ходить на этот домен; сертификат у него выдан УЦ Минцифры (см. MAX_CA_BUNDLE)
MAX_API = "https://platform-api2.max.ru"
INVITE_DAYS = 14
POLL_SECONDS = 25
CLINIC = "Ильфа"
_LOG = logging.getLogger("uvicorn.error.ilfa.messengers")

Bot = Literal["telegram", "max"]
LINK_FIELD: dict[str, str] = {"telegram": "telegram_chat_id", "max": "max_user_id"}
TITLES = {"telegram": "Telegram", "max": "MAX"}

REPLY_LINKED = (f"Готово! Клиника «{CLINIC}» будет присылать сюда напоминания о визитах. "
                "Чтобы отписаться, отправьте /stop.")
REPLY_EXPIRED = "Ссылка устарела или уже использована. Попросите в клинике новую."
REPLY_ALREADY = (f"Вы уже подключены: клиника «{CLINIC}» присылает сюда напоминания о визитах. "
                 "Чтобы отписаться, отправьте /stop.")
REPLY_TAKEN = "Эта ссылка уже подключена к другому аккаунту. Если это ошибка, обратитесь в клинику."
REPLY_HELLO = (f"Это бот напоминаний клиники «{CLINIC}». "
               "Чтобы получать сообщения, откройте ссылку-приглашение от клиники.")
REPLY_NO_INBOX = ("Это автоматические напоминания, ответы в этом чате не читаются. "
                  "Чтобы записаться или задать вопрос, позвоните в клинику.")
REPLY_STOPPED = (f"Вы отписались от сообщений клиники «{CLINIC}». "
                 "Чтобы подписаться снова, откройте ссылку-приглашение от клиники.")


class MessengerError(RuntimeError):
    def __init__(self, message: str, *, blocked: bool = False):
        super().__init__(message)
        self.blocked = blocked  # пациент заблокировал бота — подключение пора снять


def _env(name: str) -> str | None:
    return (os.environ.get(name) or "").strip() or None


def telegram_token() -> str | None:
    return _env("TELEGRAM_BOT_TOKEN")


def demo_chat() -> str | None:
    return _env("TELEGRAM_CHAT_ID")


def max_token() -> str | None:
    return _env("MAX_BOT_TOKEN")


def polling_enabled() -> bool:
    """Опрос ботов включается только явно: тот же бот может обслуживать другая программа."""
    return _env("ILFA_MESSENGER_POLLING") in {"1", "true", "yes", "on"}


def configured() -> dict[str, bool]:
    telegram, max_bot = bool(telegram_token()), bool(max_token())
    return {"telegram": telegram, "telegram_demo": bool(telegram and demo_chat()), "max": max_bot,
            # без опроса бот не узнает, что пациент нажал «Старт», — приглашать бессмысленно
            "invites": (telegram or max_bot) and polling_enabled()}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


# --- запросы к API ---------------------------------------------------------------------------------------------

def _telegram(method: str, payload: dict, timeout: float = 10) -> dict | bool:
    token = telegram_token()
    if not token:
        raise MessengerError("Telegram не настроен: задайте TELEGRAM_BOT_TOKEN")
    try:
        r = httpx.post(f"{TELEGRAM_API}/bot{token}/{method}", json=payload, timeout=timeout)
    except httpx.HTTPError as e:
        raise MessengerError(f"Telegram недоступен: {e.__class__.__name__}") from e
    try:
        data = r.json()
    except ValueError:
        data = {}
    if r.status_code == 200 and isinstance(data, dict) and data.get("ok"):
        return data.get("result")
    description = data.get("description") if isinstance(data, dict) else None
    raise MessengerError(f"Telegram ответил {r.status_code}: {description or r.text[:200]}",
                         blocked=r.status_code == 403)


@lru_cache(maxsize=4)
def _max_ssl(extra_ca: str | None) -> ssl.SSLContext:
    context = ssl.create_default_context(cafile=certifi.where())
    if extra_ca:
        context.load_verify_locations(cafile=extra_ca)
    return context


def max_ssl() -> ssl.SSLContext:
    try:
        return _max_ssl(_env("MAX_CA_BUNDLE"))
    except OSError as e:
        raise MessengerError("MAX: не удалось прочитать сертификат из MAX_CA_BUNDLE") from e


def _max(method: str, path: str, *, params: dict | None = None, json: dict | None = None,
         timeout: float = 10) -> dict:
    token = max_token()
    if not token:
        raise MessengerError("MAX не настроен: задайте MAX_BOT_TOKEN")
    try:
        r = httpx.request(method, MAX_API + path, params=params, json=json, headers={"Authorization": token},
                          timeout=timeout, verify=max_ssl())
    except httpx.ConnectError as e:
        raise MessengerError("MAX недоступен: не удалось установить защищённое соединение. "
                             "Проверьте сертификат Минцифры в MAX_CA_BUNDLE") from e
    except httpx.HTTPError as e:
        raise MessengerError(f"MAX недоступен: {e.__class__.__name__}") from e
    try:
        data = r.json()
    except ValueError:
        data = {}
    if r.status_code == 200 and not (isinstance(data, dict) and data.get("success") is False):
        return data if isinstance(data, dict) else {}
    message = data.get("message") if isinstance(data, dict) else None
    code = data.get("code") if isinstance(data, dict) else None
    # 403 бывает и из-за прав самого бота: подключение снимаем, только если MAX прямо говорит о блокировке
    blocked = r.status_code == 403 and "block" in f"{code} {message}".lower()
    hint = (" Если пациент заблокировал бота, отключите MAX в его карточке"
            if r.status_code == 403 and not blocked else "")
    raise MessengerError(f"MAX ответил {r.status_code}: {message or r.text[:200]}.{hint}", blocked=blocked)


def telegram_send(chat_id: str, text: str) -> None:
    _telegram("sendMessage", {"chat_id": chat_id, "text": text})


def max_send(user_id: str, text: str) -> None:
    _max("POST", "/messages", params={"user_id": int(user_id)}, json={"text": text})


_USERNAMES: dict[tuple[str, str], str] = {}


def bot_username(bot: Bot) -> str:
    """Имя бота для ссылки-приглашения: из настроек, иначе спрашиваем у API (один раз на токен)."""
    preset = _env("TELEGRAM_BOT_USERNAME" if bot == "telegram" else "MAX_BOT_USERNAME")
    if preset:
        return preset.lstrip("@")
    token = telegram_token() if bot == "telegram" else max_token()
    key = (bot, token or "")
    if key not in _USERNAMES:
        me = _telegram("getMe", {}) if bot == "telegram" else _max("GET", "/me")
        name = me.get("username") if isinstance(me, dict) else None
        if not name:
            raise MessengerError(f"{TITLES[bot]}: у бота нет имени, задайте его в настройках бота")
        _USERNAMES[key] = name
    return _USERNAMES[key]


# --- отправка из карточки ---------------------------------------------------------------------------------------

def deliver(bot: Bot, patient: Patient, text: str) -> str:
    """Отправить пациенту и вернуть канал для журнала: telegram, max или telegram_demo — ушло в демо-чат.

    Заблокировавшему бота пациенту снимает подключение (сохраняет вызывающий).
    """
    field = LINK_FIELD[bot]
    chat = getattr(patient, field)
    try:
        if bot == "telegram":
            if chat:
                telegram_send(chat, text)
            elif telegram_token() and demo_chat():
                telegram_send(demo_chat(), f"[Демо · {patient.last_name} {patient.first_name}]\n\n{text}")
                return "telegram_demo"
            elif telegram_token():
                raise MessengerError("Пациент не подключил Telegram — отправьте ему приглашение из карточки")
            else:
                raise MessengerError("Telegram не настроен: задайте TELEGRAM_BOT_TOKEN")
        else:
            if not max_token():
                raise MessengerError("MAX не настроен: задайте MAX_BOT_TOKEN")
            if not chat:
                raise MessengerError("Пациент не подключил MAX — отправьте ему приглашение из карточки")
            max_send(chat, text)
    except MessengerError as e:
        if e.blocked and chat:
            setattr(patient, field, None)
            patient.messenger_token = None
            raise MessengerError(f"Пациент заблокировал бота {TITLES[bot]} — подключение снято. "
                                 "Чтобы писать снова, нужно новое приглашение") from e
        raise
    return bot


# --- приглашение и подключение ----------------------------------------------------------------------------------

def invite_token(patient: Patient) -> str:
    """Метка ссылки-приглашения: одна на пациента, живёт INVITE_DAYS дней и гаснет после подключения."""
    now = _utcnow()
    fresh = patient.messenger_token_at and patient.messenger_token_at >= now - timedelta(days=INVITE_DAYS)
    if not (patient.messenger_token and fresh):
        patient.messenger_token = secrets.token_urlsafe(12)  # 16 символов A–Z, a–z, 0–9, «-», «_»
        patient.messenger_token_at = now
    return patient.messenger_token


INVITE_BASE = {"telegram": "https://t.me", "max": "https://max.ru"}


def invite_links(patient: Patient) -> dict:
    """Ссылки на настроенных ботов. Сбой одного бота не мешает пригласить в другой — он попадает в errors."""
    token = invite_token(patient)
    on = configured()
    links: dict = {"telegram": None, "max": None, "errors": []}
    for bot, base in INVITE_BASE.items():
        if not on[bot]:
            continue
        try:
            links[bot] = f"{base}/{bot_username(bot)}?start={token}"
        except MessengerError as e:
            links["errors"].append(str(e))
    if links["errors"] and not (links["telegram"] or links["max"]):
        raise MessengerError("; ".join(links["errors"]))
    return links


LinkResult = Literal["linked", "expired", "taken"]


def link_chat(session: Session, bot: Bot, token: str, chat: str) -> LinkResult:
    since = _utcnow() - timedelta(days=INVITE_DAYS)
    patient = session.scalar(select(Patient).where(Patient.messenger_token == token,
                                                   Patient.messenger_token_at >= since))
    if patient is None:
        return "expired"
    field = LINK_FIELD[bot]
    current = getattr(patient, field)
    if current and current != chat:
        return "taken"  # подключённый чат не перехватить, только снять в карточке
    setattr(patient, field, chat)
    # ссылка одноразовая: пересланное приглашение не подключит чужой чат ни к этому, ни к другому мессенджеру
    patient.messenger_token = None
    session.commit()
    return "linked"


def unlink_patient(patient: Patient, bot: Bot) -> None:
    """Отключение из карточки: заодно гасит выданное приглашение (сохраняет вызывающий)."""
    setattr(patient, LINK_FIELD[bot], None)
    patient.messenger_token = None


def unlink_chat(session: Session, bot: Bot, chat: str) -> int:
    column = getattr(Patient, LINK_FIELD[bot])
    count = session.execute(update(Patient).where(column == chat).values(
        {LINK_FIELD[bot]: None, "messenger_token": None})).rowcount
    session.commit()
    return count


def _is_linked(session: Session, bot: Bot, chat: str) -> bool:
    column = getattr(Patient, LINK_FIELD[bot])
    return session.scalar(select(Patient.id).where(column == chat).limit(1)) is not None


def _start_reply(session: Session, bot: Bot, payload: str, chat: str) -> str:
    result = link_chat(session, bot, payload, chat) if payload else None
    if result == "linked":
        return REPLY_LINKED
    if result == "taken":
        return REPLY_TAKEN
    # повторный «Старт» уже подключённого пациента (в том числе по использованной ссылке)
    if _is_linked(session, bot, chat):
        return REPLY_ALREADY
    return REPLY_EXPIRED if payload else REPLY_HELLO


def _is_stop(text: str) -> bool:
    return text.strip().lower().split("@")[0] in {"/stop", "стоп", "отписаться"}


# --- входящие обновления ----------------------------------------------------------------------------------------

def handle_telegram_update(update: dict, session_factory: Callable[[], Session] = SessionLocal) -> None:
    member = update.get("my_chat_member")
    if member:
        if member.get("chat", {}).get("type") == "private" and member.get("new_chat_member", {}).get("status") == "kicked":
            with session_factory() as session:
                unlink_chat(session, "telegram", str(member["chat"]["id"]))
        return
    message = update.get("message")
    if not message or message.get("chat", {}).get("type") != "private":
        return
    chat, text = str(message["chat"]["id"]), (message.get("text") or "").strip()
    with session_factory() as session:
        if text.startswith("/start"):
            reply = _start_reply(session, "telegram", text.partition(" ")[2].strip(), chat)
        elif _is_stop(text):
            unlink_chat(session, "telegram", chat)
            reply = REPLY_STOPPED
        else:
            reply = REPLY_NO_INBOX if _is_linked(session, "telegram", chat) else REPLY_HELLO
    telegram_send(chat, reply)


def handle_max_update(update: dict, session_factory: Callable[[], Session] = SessionLocal) -> None:
    kind = update.get("update_type")
    if kind == "bot_started":
        user = str((update.get("user") or {}).get("user_id") or "")
        if not user:
            return
        with session_factory() as session:
            reply = _start_reply(session, "max", (update.get("payload") or "").strip(), user)
        max_send(user, reply)
    elif kind == "message_created":
        message = update.get("message") or {}
        if (message.get("recipient") or {}).get("chat_type", "dialog") != "dialog":
            return
        sender = message.get("sender") or {}
        user, text = str(sender.get("user_id") or ""), ((message.get("body") or {}).get("text") or "").strip()
        if not user or sender.get("is_bot"):
            return
        with session_factory() as session:
            if _is_stop(text):
                unlink_chat(session, "max", user)
                reply = REPLY_STOPPED
            elif text.startswith("/start"):
                reply = _start_reply(session, "max", "", user)
            else:
                reply = REPLY_NO_INBOX if _is_linked(session, "max", user) else REPLY_HELLO
        max_send(user, reply)


async def poll_telegram() -> None:
    offset = None
    while True:
        try:
            token = telegram_token()
            async with httpx.AsyncClient(timeout=POLL_SECONDS + 15) as client:
                r = await client.post(f"{TELEGRAM_API}/bot{token}/getUpdates", json={
                    "timeout": POLL_SECONDS, "offset": offset, "allowed_updates": ["message", "my_chat_member"]})
            data = r.json()
            if not data.get("ok"):
                # 409 — у бота есть webhook или его опрашивает другая программа
                _LOG.warning("Telegram getUpdates failed status=%s", r.status_code)
                await asyncio.sleep(60 if r.status_code == 409 else 15)
                continue
            for item in data.get("result", []):
                offset = item["update_id"] + 1
                try:
                    await asyncio.to_thread(handle_telegram_update, item)
                except Exception:
                    _LOG.exception("Unable to handle Telegram update")
        except asyncio.CancelledError:
            raise
        except Exception as e:
            _LOG.warning("Telegram polling unavailable: %s", e.__class__.__name__)
            await asyncio.sleep(15)


async def poll_max() -> None:
    marker = None
    while True:
        try:
            params = {"timeout": POLL_SECONDS} | ({"marker": marker} if marker is not None else {})
            async with httpx.AsyncClient(timeout=POLL_SECONDS + 15, verify=max_ssl()) as client:
                r = await client.get(MAX_API + "/updates", params=params, headers={"Authorization": max_token()})
            if r.status_code != 200:
                _LOG.warning("MAX updates failed status=%s", r.status_code)
                await asyncio.sleep(15)
                continue
            data = r.json()
            marker = data.get("marker", marker)
            for item in data.get("updates", []):
                try:
                    await asyncio.to_thread(handle_max_update, item)
                except Exception:
                    _LOG.exception("Unable to handle MAX update")
        except asyncio.CancelledError:
            raise
        except Exception as e:
            _LOG.warning("MAX polling unavailable: %s", e.__class__.__name__)
            await asyncio.sleep(15)


def pollers() -> list:
    """Фоновые опросы ботов: только при ILFA_MESSENGER_POLLING=1, чтобы не отнимать обновления у другой программы."""
    if not polling_enabled():
        return []
    on = configured()
    return [poll for poll, enabled in ((poll_telegram, on["telegram"]), (poll_max, on["max"])) if enabled]
