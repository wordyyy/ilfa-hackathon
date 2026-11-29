"""CLI на отдельной SQLite-базе во временной папке: подготовка демо и выгрузка датасета."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
RAW = BACKEND.parent / "data" / "raw"

pytestmark = pytest.mark.skipif(not RAW.exists(), reason="нет data/raw — распакуйте выгрузку")


def run(tmp_path, *args, **env):
    full_env = os.environ | {"ILFA_DATABASE_URL": f"sqlite:///{tmp_path / 'demo.db'}"} | env
    return subprocess.run([sys.executable, "-m", "app.cli", *args], cwd=BACKEND, env=full_env,
                          capture_output=True, text=True, timeout=300)


def test_prepare_demo_and_export(tmp_path):
    r = run(tmp_path, "prepare-demo", str(RAW), "--count", "5", ILFA_DEMO_MANAGER_PASSWORD="manager-pass-1")
    assert r.returncode == 0, r.stderr
    assert "8652" in r.stdout and "Демо-контакты: 5" in r.stdout and "manager" in r.stdout
    again = run(tmp_path, "prepare-demo", str(RAW), "--count", "5")  # повторный запуск безопасен
    assert again.returncode == 0 and "Демо-контакты: 5" in again.stdout

    out = tmp_path / "features.csv"
    r = run(tmp_path, "export-features", "--out", str(out))
    assert r.returncode == 0, r.stderr
    header = out.read_text(encoding="utf-8").splitlines()[0]
    assert header.startswith("patient_id,cutoff") and "returned_90d" in header


def test_short_demo_password_rejected(tmp_path):
    r = run(tmp_path, "prepare-demo", str(RAW), "--count", "1", ILFA_DEMO_ADMIN_PASSWORD="short")
    assert r.returncode != 0 and "короче 8" in (r.stdout + r.stderr)


def test_missing_path_and_bad_horizon(tmp_path):
    r = run(tmp_path, "prepare-demo", str(tmp_path / "нет-такой-папки"))
    assert r.returncode != 0 and "не найден" in (r.stdout + r.stderr) and "Traceback" not in r.stderr
    r = run(tmp_path, "export-features", "--horizon", "0")
    assert r.returncode != 0 and "Traceback" not in r.stderr
