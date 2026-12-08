from datetime import timedelta

import pytest

from app import db, messengers
from app.routes.queue import _reachable_ids


class Resp:
    def __init__(self, status=200, data=None):
        self.status_code, self._data = status, data if data is not None else {"ok": True, "result": {}}
        self.text = str(self._data)

    def json(self):
        return self._data


@pytest.fixture
def bots(monkeypatch):
    """Оба бота настроены; запросы к API записываются, а не уходят в сеть."""
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "tg-token")
    monkeypatch.delenv("TELEGRAM_CHAT_ID", raising=False)
    monkeypatch.setenv("TELEGRAM_BOT_USERNAME", "ilfa_bot")
    monkeypatch.setenv("MAX_BOT_TOKEN", "max-token")
    monkeypatch.setenv("MAX_BOT_USERNAME", "ilfa_max_bot")
    monkeypatch.setenv("ILFA_MESSENGER_POLLING", "1")
    calls = []

    def fake_post(url, json, timeout):
        calls.append(("telegram", url.rsplit("/", 1)[-1], json))
        return Resp()

    def fake_request(method, url, params=None, json=None, headers=None, timeout=None, verify=None):
        assert headers == {"Authorization": "max-token"}
        calls.append(("max", url.removeprefix(messengers.MAX_API), params, json))
        return Resp(data={"message": {}})

    monkeypatch.setattr(messengers.httpx, "post", fake_post)
    monkeypatch.setattr(messengers.httpx, "request", fake_request)
    return calls


@pytest.fixture
def patient(client, add_visit):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", "Врач", 3000)], sex="M")
    pid = add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", "Врач", 5000)],
                    comment="Презентация плана лечения", sex="M")
    client.patch(f"/api/patients/{pid}", json={"marketing_consent": True})
    return pid


def _token(url):
    return url.split("start=")[1]


def test_meta_lists_configured_channels(client, bots, monkeypatch):
    assert client.get("/api/meta").json()["channels"] == {
        "telegram": True, "telegram_demo": False, "max": True, "invites": True}
    monkeypatch.delenv("MAX_BOT_TOKEN")
    assert client.get("/api/meta").json()["channels"]["max"] is False
    monkeypatch.setenv("ILFA_MESSENGER_POLLING", "0")
    assert client.get("/api/meta").json()["channels"]["invites"] is False


def test_invite_links_and_linking(client, session_factory, bots, patient):
    links = client.post(f"/api/patients/{patient}/messenger-invite").json()
    assert links["telegram"].startswith("https://t.me/ilfa_bot?start=")
    assert links["max"].startswith("https://max.ru/ilfa_max_bot?start=")
    token = _token(links["telegram"])
    assert _token(links["max"]) == token
    # повторное приглашение — та же ссылка: уже отправленная пациенту не перестаёт работать
    assert _token(client.post(f"/api/patients/{patient}/messenger-invite").json()["telegram"]) == token

    update = {"message": {"chat": {"id": 555, "type": "private"}, "text": f"/start {token}"}}
    messengers.handle_telegram_update(update, session_factory)
    assert bots[-1] == ("telegram", "sendMessage", {"chat_id": "555", "text": messengers.REPLY_LINKED})
    # ссылка одноразовая: второй мессенджер по ней не подключить, а повторный «Старт» — «вы уже подключены»
    messengers.handle_max_update({"update_type": "bot_started", "payload": token, "user": {"user_id": 777}},
                                 session_factory)
    assert bots[-1] == ("max", "/messages", {"user_id": 777}, {"text": messengers.REPLY_EXPIRED})
    messengers.handle_telegram_update(update, session_factory)
    assert bots[-1][2]["text"] == messengers.REPLY_ALREADY
    fresh = _token(client.post(f"/api/patients/{patient}/messenger-invite").json()["max"])
    assert fresh != token
    messengers.handle_max_update({"update_type": "bot_started", "payload": fresh, "user": {"user_id": 777}},
                                 session_factory)
    assert bots[-1] == ("max", "/messages", {"user_id": 777}, {"text": messengers.REPLY_LINKED})
    card = client.get(f"/api/patients/{patient}").json()
    assert card["messengers"] == {"telegram": True, "max": True}
    # без телефона пациент с мессенджером всё равно доступен для сообщений
    assert card["phone"] is None
    with session_factory() as s:
        assert patient in _reachable_ids(s)


def test_forwarded_link_cannot_take_over_linked_chat(client, session_factory, bots, patient):
    token = _token(client.post(f"/api/patients/{patient}/messenger-invite").json()["telegram"])
    for chat in (1, 2):
        messengers.handle_telegram_update({"message": {"chat": {"id": chat, "type": "private"},
                                                       "text": f"/start {token}"}}, session_factory)
    assert bots[-1][2]["text"] == messengers.REPLY_EXPIRED
    # и через другой мессенджер пересланная ссылка тоже не работает
    messengers.handle_max_update({"update_type": "bot_started", "payload": token, "user": {"user_id": 9}},
                                 session_factory)
    assert bots[-1][3] == {"text": messengers.REPLY_EXPIRED}
    with session_factory() as s:
        p = s.get(db.Patient, patient)
        assert p.telegram_chat_id == "1" and p.max_user_id is None


def test_new_invite_cannot_take_over_linked_chat(client, session_factory, bots, patient):
    _link(client, session_factory, patient)
    token = _token(client.post(f"/api/patients/{patient}/messenger-invite").json()["telegram"])
    messengers.handle_telegram_update({"message": {"chat": {"id": 2, "type": "private"},
                                                   "text": f"/start {token}"}}, session_factory)
    assert bots[-1][2]["text"] == messengers.REPLY_TAKEN
    with session_factory() as s:
        assert s.get(db.Patient, patient).telegram_chat_id == "555"


def test_expired_or_unknown_link(client, session_factory, bots, patient):
    token = _token(client.post(f"/api/patients/{patient}/messenger-invite").json()["telegram"])
    with session_factory() as s:
        p = s.get(db.Patient, patient)
        p.messenger_token_at -= timedelta(days=messengers.INVITE_DAYS + 1)
        s.commit()
    messengers.handle_telegram_update({"message": {"chat": {"id": 9, "type": "private"},
                                                   "text": f"/start {token}"}}, session_factory)
    assert bots[-1][2]["text"] == messengers.REPLY_EXPIRED
    messengers.handle_telegram_update({"message": {"chat": {"id": 9, "type": "private"}, "text": "/start"}},
                                      session_factory)
    assert bots[-1][2]["text"] == messengers.REPLY_HELLO
    # устаревшая ссылка заменяется новой
    assert _token(client.post(f"/api/patients/{patient}/messenger-invite").json()["telegram"]) != token


def _link(client, session_factory, patient):
    token = _token(client.post(f"/api/patients/{patient}/messenger-invite").json()["telegram"])
    messengers.handle_telegram_update({"message": {"chat": {"id": 555, "type": "private"},
                                                   "text": f"/start {token}"}}, session_factory)
    token = _token(client.post(f"/api/patients/{patient}/messenger-invite").json()["max"])
    messengers.handle_max_update({"update_type": "bot_started", "payload": token, "user": {"user_id": 777}},
                                 session_factory)


def test_send_to_linked_patient(client, session_factory, bots, patient):
    _link(client, session_factory, patient)
    r = client.post(f"/api/patients/{patient}/communications", json={"channel": "telegram", "text": "Привет"})
    assert r.json()["status"] == "sent"
    assert bots[-1] == ("telegram", "sendMessage", {"chat_id": "555", "text": "Привет"})
    r = client.post(f"/api/patients/{patient}/communications", json={"channel": "max", "text": "Привет"})
    assert r.json()["status"] == "sent"
    assert bots[-1] == ("max", "/messages", {"user_id": 777}, {"text": "Привет"})
    # повторное нажатие не шлёт второе сообщение, а ушедшее не отменить
    sent = len(bots)
    again = client.post(f"/api/patients/{patient}/communications", json={"channel": "max", "text": "Привет"})
    assert again.json()["duplicate"] is True and len(bots) == sent
    assert client.delete(f"/api/communications/{r.json()['id']}").status_code == 409


def test_unlinked_patient_gets_clear_error(client, bots, patient):
    for channel in ("telegram", "max"):
        r = client.post(f"/api/patients/{patient}/communications", json={"channel": channel, "text": "Привет"})
        assert r.json()["status"] == "failed" and "не подключил" in r.json()["error"]
    assert not bots


def test_blocked_bot_unlinks_patient(client, session_factory, bots, patient, monkeypatch):
    _link(client, session_factory, patient)
    monkeypatch.setattr(messengers.httpx, "post", lambda url, json, timeout: Resp(
        403, {"ok": False, "description": "Forbidden: bot was blocked by the user"}))
    r = client.post(f"/api/patients/{patient}/communications", json={"channel": "telegram", "text": "Привет"})
    assert r.json()["status"] == "failed" and "заблокировал" in r.json()["error"]
    assert client.get(f"/api/patients/{patient}").json()["messengers"] == {"telegram": False, "max": True}


def test_max_403_unlinks_only_when_blocked(client, session_factory, bots, patient, monkeypatch):
    _link(client, session_factory, patient)
    answer = {"code": "access.denied", "message": "Bot has no access"}
    monkeypatch.setattr(messengers.httpx, "request", lambda *a, **k: Resp(403, answer))
    r = client.post(f"/api/patients/{patient}/communications", json={"channel": "max", "text": "Привет"})
    assert r.json()["status"] == "failed" and "отключите MAX" in r.json()["error"]
    assert client.get(f"/api/patients/{patient}").json()["messengers"]["max"] is True
    answer.update(code="chat.denied", message="User blocked the bot")
    r = client.post(f"/api/patients/{patient}/communications", json={"channel": "max", "text": "Привет!"})
    assert "заблокировал" in r.json()["error"]
    assert client.get(f"/api/patients/{patient}").json()["messengers"]["max"] is False


def test_invite_survives_one_broken_bot(client, bots, patient, monkeypatch):
    monkeypatch.delenv("MAX_BOT_USERNAME")
    monkeypatch.setattr(messengers.httpx, "request", lambda *a, **k: Resp(500, {"message": "down"}))
    links = client.post(f"/api/patients/{patient}/messenger-invite").json()
    assert links["telegram"].startswith("https://t.me/ilfa_bot?start=") and links["max"] is None
    assert links["errors"] and "MAX" in links["errors"][0]
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN")
    assert client.post(f"/api/patients/{patient}/messenger-invite").status_code == 502


def test_demo_chat_is_recorded_as_demo(client, bots, patient, monkeypatch):
    monkeypatch.setenv("TELEGRAM_CHAT_ID", "42")
    r = client.post(f"/api/patients/{patient}/communications", json={"channel": "telegram", "text": "Привет"})
    assert r.json()["status"] == "sent" and r.json()["channel"] == "telegram_demo"
    assert bots[-1][2]["chat_id"] == "42"
    sent = len(bots)
    again = client.post(f"/api/patients/{patient}/communications", json={"channel": "telegram", "text": "Привет"})
    assert again.json()["duplicate"] is True and len(bots) == sent
    assert client.delete(f"/api/communications/{r.json()['id']}").status_code == 409


def test_stop_and_manual_unlink(client, session_factory, bots, patient):
    _link(client, session_factory, patient)
    messengers.handle_telegram_update({"message": {"chat": {"id": 555, "type": "private"}, "text": "/stop"}},
                                      session_factory)
    assert bots[-1][2]["text"] == messengers.REPLY_STOPPED
    card = client.delete(f"/api/patients/{patient}/messengers/max").json()
    assert card["messengers"] == {"telegram": False, "max": False}


def test_unlink_cancels_pending_invite(client, session_factory, bots, patient):
    _link(client, session_factory, patient)
    token = _token(client.post(f"/api/patients/{patient}/messenger-invite").json()["telegram"])
    client.delete(f"/api/patients/{patient}/messengers/telegram")
    messengers.handle_telegram_update({"message": {"chat": {"id": 2, "type": "private"},
                                                   "text": f"/start {token}"}}, session_factory)
    assert bots[-1][2]["text"] == messengers.REPLY_EXPIRED
    with session_factory() as s:
        assert s.get(db.Patient, patient).telegram_chat_id is None


def test_replies_explain_that_chat_is_not_read(client, session_factory, bots, patient):
    _link(client, session_factory, patient)
    messengers.handle_telegram_update({"message": {"chat": {"id": 555, "type": "private"}, "text": "Запишите меня"}},
                                      session_factory)
    assert bots[-1][2]["text"] == messengers.REPLY_NO_INBOX
    messengers.handle_max_update({"update_type": "message_created", "message": {
        "sender": {"user_id": 777}, "recipient": {"chat_type": "dialog"}, "body": {"text": "Спасибо"}}},
        session_factory)
    assert bots[-1][3] == {"text": messengers.REPLY_NO_INBOX}
    # группы бот не обслуживает
    before = len(bots)
    messengers.handle_telegram_update({"message": {"chat": {"id": -5, "type": "group"}, "text": "/start x"}},
                                      session_factory)
    assert len(bots) == before


def test_link_channels_need_phone(client, patient):
    for channel in ("whatsapp", "telegram_link"):
        r = client.post(f"/api/patients/{patient}/communications", json={"channel": channel, "text": "Привет"})
        assert r.status_code == 422
    client.patch(f"/api/patients/{patient}", json={"phone": "+7 916 000 00 00"})
    r = client.post(f"/api/patients/{patient}/communications", json={"channel": "whatsapp", "text": "Привет"})
    assert r.json()["status"] == "sent" and r.json()["channel"] == "whatsapp"
    assert client.delete(f"/api/communications/{r.json()['id']}").status_code == 204  # ручную отметку можно отменить


def test_invite_needs_a_configured_bot(client, patient, monkeypatch):
    for name in ("TELEGRAM_BOT_TOKEN", "MAX_BOT_TOKEN"):
        monkeypatch.delenv(name, raising=False)
    assert client.post(f"/api/patients/{patient}/messenger-invite").status_code == 409


def test_invite_needs_polling(client, bots, patient, monkeypatch):
    monkeypatch.delenv("ILFA_MESSENGER_POLLING")
    r = client.post(f"/api/patients/{patient}/messenger-invite")
    assert r.status_code == 409 and "ILFA_MESSENGER_POLLING" in r.json()["detail"]


def test_pollers_are_opt_in(bots, monkeypatch):
    assert len(messengers.pollers()) == 2
    monkeypatch.setenv("ILFA_MESSENGER_POLLING", "0")
    assert messengers.pollers() == []
    monkeypatch.delenv("ILFA_MESSENGER_POLLING")
    assert messengers.pollers() == []
