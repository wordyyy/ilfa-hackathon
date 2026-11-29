"""Загрузка выгрузки из папки или архива: `uv run python -m app.cli import ../data/raw`."""

import argparse
import time
from pathlib import Path

from .db import SessionLocal, init_db
from .importer import import_files, iter_dir, iter_xls


def main() -> None:
    ap = argparse.ArgumentParser(prog="app.cli")
    sub = ap.add_subparsers(dest="cmd", required=True)
    imp = sub.add_parser("import", help="загрузить .xls / .zip из папки или файла")
    imp.add_argument("path", type=Path)
    args = ap.parse_args()

    init_db()
    path: Path = args.path
    files = iter_dir(path) if path.is_dir() else iter_xls(path.name, path.read_bytes())
    t = time.time()
    with SessionLocal() as session:
        report = import_files(session, files)
    print(f"Файлов: {report.files}, новых визитов: {report.created}, обновлено: {report.updated}, "
          f"новых пациентов: {report.new_patients}, ошибок: {len(report.errors)} "
          f"({time.time() - t:.1f} с)")
    for e in report.errors[:20]:
        print(" ", e["file"], "—", e["error"])


if __name__ == "__main__":
    main()
