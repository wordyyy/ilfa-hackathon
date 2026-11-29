"""Команды обслуживания: импорт выгрузок, пользователи.

  uv run python -m app.cli import ../data/raw
  uv run python -m app.cli user <логин> "<Имя>" --role admin|manager   (пароль спросит или возьмёт из ILFA_PASSWORD)
  uv run python -m app.cli user <логин> --disable
  uv run python -m app.cli demo [--count 30] | demo --reset
"""

import argparse
import getpass
import os
import sys
import time
from pathlib import Path

from .auth import ROLES, disable_user, upsert_user
from .db import SessionLocal, init_db
from .demo import reset_demo, seed_demo
from .importer import import_files, iter_dir, iter_xls


def _import(path: Path) -> None:
    files = iter_dir(path) if path.is_dir() else iter_xls(path.name, path.read_bytes())
    t = time.time()
    with SessionLocal() as session:
        report = import_files(session, files)
    print(f"Файлов: {report.files}, новых визитов: {report.created}, обновлено: {report.updated}, "
          f"новых пациентов: {report.new_patients}, ошибок: {len(report.errors)} "
          f"({time.time() - t:.1f} с)")
    for e in report.errors[:20]:
        print(" ", e["file"], "—", e["error"])


def main() -> None:
    ap = argparse.ArgumentParser(prog="app.cli")
    sub = ap.add_subparsers(dest="cmd", required=True)
    imp = sub.add_parser("import", help="загрузить .xls / .zip из папки или файла")
    imp.add_argument("path", type=Path)
    usr = sub.add_parser("user", help="создать пользователя или сменить ему пароль")
    usr.add_argument("login")
    usr.add_argument("name", nargs="?", help="имя сотрудника (не нужно с --disable)")
    usr.add_argument("--disable", action="store_true", help="закрыть доступ и завершить все сессии")
    usr.add_argument("--role", choices=sorted(ROLES), default="manager")
    demo = sub.add_parser("demo", help="тестовые телефоны и согласия у первых пациентов очереди")
    demo.add_argument("--count", type=int, default=30)
    demo.add_argument("--reset", action="store_true", help="убрать демо-контакты, их сообщения и задачи")
    args = ap.parse_args()

    init_db()
    if args.cmd == "import":
        _import(args.path)
    elif args.cmd == "user" and args.disable:
        with SessionLocal() as session:
            ok = disable_user(session, args.login)
        sys.exit(f"Доступ для {args.login} закрыт" if ok else f"Пользователь {args.login} не найден")
    elif args.cmd == "user":
        if not args.name:
            sys.exit("Укажите имя сотрудника")
        password = os.environ.get("ILFA_PASSWORD") or getpass.getpass("Пароль: ")
        if len(password) < 8:
            sys.exit("Пароль должен быть не короче 8 символов")
        with SessionLocal() as session:
            u = upsert_user(session, args.login, args.name, args.role, password)
        print(f"Пользователь {u.login} ({ROLES[u.role]}) сохранён")
    elif args.cmd == "demo":
        with SessionLocal() as session:
            if args.reset:
                print(f"Сброшено демо-контактов: {reset_demo(session)}")
            else:
                print(f"Демо-контакты заполнены у {seed_demo(session, args.count)} пациентов")


if __name__ == "__main__":
    main()
