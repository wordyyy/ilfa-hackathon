"""Команды обслуживания: импорт выгрузок, пользователи.

  uv run python -m app.cli import ../data/raw
  uv run python -m app.cli user <логин> "<Имя>" --role admin|manager   (пароль спросит или возьмёт из ILFA_PASSWORD)
  uv run python -m app.cli user <логин> --disable
  uv run python -m app.cli demo [--count 30] | demo --reset
  uv run python -m app.cli prepare-demo ../data/raw [--count 30]      (пароли из ILFA_DEMO_ADMIN/MANAGER_PASSWORD)
  uv run python -m app.cli report [--out ../data/report]
  uv run python -m app.cli export-features [--cutoff ГГГГ-ММ-ДД] [--horizon 90] [--out ../data/features.csv]
"""

import argparse
import getpass
import os
import sys
import time
from datetime import date
from pathlib import Path

from .auth import ROLES, disable_user, upsert_user
from .db import DEFAULT_DB, SessionLocal, init_db
from .demo import reset_demo, seed_demo
from .features import build_dataset, write_csv
from .importer import import_files, iter_cards, iter_dir

DEMO_USERS = [("ILFA_DEMO_ADMIN_PASSWORD", "admin", "Администратор", "admin"),
              ("ILFA_DEMO_MANAGER_PASSWORD", "manager", "Менеджер", "manager")]


def _positive_int(value: str) -> int:
    n = int(value)
    if n < 1:
        raise argparse.ArgumentTypeError("нужно целое число не меньше 1")
    return n


def _import(path: Path) -> None:
    if not path.exists():
        sys.exit(f"Папка или файл с выгрузками не найдены: {path}")
    files = iter_dir(path) if path.is_dir() else iter_cards(path.name, path.read_bytes())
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
    imp = sub.add_parser("import", help="загрузить .xls / .xlsx / .zip из папки или файла")
    imp.add_argument("path", type=Path)
    usr = sub.add_parser("user", help="создать пользователя или сменить ему пароль")
    usr.add_argument("login")
    usr.add_argument("name", nargs="?", help="имя сотрудника (не нужно с --disable)")
    usr.add_argument("--disable", action="store_true", help="закрыть доступ и завершить все сессии")
    usr.add_argument("--role", choices=sorted(ROLES), default="manager")
    feat = sub.add_parser("export-features", help="CSV для обучения модели: признаки на дату среза и метка возврата")
    feat.add_argument("--cutoff", type=date.fromisoformat,
                      help="дата среза ГГГГ-ММ-ДД (по умолчанию последняя дата − горизонт)")
    feat.add_argument("--horizon", type=_positive_int, default=90, help="за сколько дней после среза считать возврат")
    feat.add_argument("--out", type=Path, default=DEFAULT_DB.parent / "features.csv")
    prep = sub.add_parser("prepare-demo", help="подготовить базу к показу: импорт, демо-контакты, пользователи")
    prep.add_argument("path", type=Path, help="папка или архив с выгрузками")
    prep.add_argument("--count", type=int, default=30)
    rep = sub.add_parser("report", help="графики PNG и сводка для презентации")
    rep.add_argument("--out", type=Path, default=DEFAULT_DB.parent / "report")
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
    elif args.cmd == "prepare-demo":
        passwords = {env: os.environ.get(env) for env, *_ in DEMO_USERS}
        for env, pw in passwords.items():
            if pw and len(pw) < 8:
                sys.exit(f"{env}: пароль короче 8 символов")
        _import(args.path)
        with SessionLocal() as session:
            reset_demo(session)
            filled = seed_demo(session, args.count)
            for env, login, name, role in DEMO_USERS:
                if passwords[env]:
                    upsert_user(session, login, name, role, passwords[env])
                    print(f"Пользователь {login} ({ROLES[role]}) готов")
        print(f"Демо-контакты: {filled}. База готова к показу.")
    elif args.cmd == "report":
        from .report import build_report  # matplotlib грузим только для отчёта
        with SessionLocal() as session:
            info = build_report(session, args.out)
        print(f"Отчёт: {args.out} — {len(info['files'])} файлов, пациентов {info['patients']}, "
              f"визитов {info['visits']}")
    elif args.cmd == "export-features":
        with SessionLocal() as session:
            try:
                rows = build_dataset(session, args.cutoff, args.horizon)
            except ValueError as e:
                sys.exit(str(e))
        write_csv(rows, args.out)
        if rows:
            positive = sum(r[f"returned_{args.horizon}d"] for r in rows)
            paid = sum(r[f"returned_paid_{args.horizon}d"] for r in rows)
            print(f"{len(rows)} пациентов → {args.out}; вернулись за {args.horizon} дн.: "
                  f"{positive} ({positive / len(rows):.0%}), из них с оплатой: {paid} ({paid / len(rows):.0%})")
        else:
            print("Нет визитов до даты среза — файл пустой")


if __name__ == "__main__":
    main()
