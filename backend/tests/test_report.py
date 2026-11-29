from app.report import FILES, build_report

DOC = "Миловзорова Арина Романовна"


def test_report_builds_files(session_factory, add_visit, tmp_path):
    add_visit("Петров Пётр", "2026-09-30", [("Лечение кариеса", DOC, 3000)])
    add_visit("Иванов Иван", "2026-06-01", [("Профессиональная гигиена полости рта", DOC, 9000)])
    add_visit("Иванов Иван", "2026-08-01", [("Лечение кариеса", DOC, 5000)], comment="Презентация плана")
    out = tmp_path / "report"
    with session_factory() as s:
        info = build_report(s, out)
    assert info == {"patients": 2, "visits": 3, "revenue": 17000, "files": FILES}
    for name in FILES:
        assert (out / name).stat().st_size > 500, name
    summary = (out / "summary.md").read_text(encoding="utf-8")
    assert "17 000 ₽" in summary and "Незавершённое лечение" in summary and "×" in summary


def test_report_on_empty_base(session_factory, tmp_path):
    with session_factory() as s:
        info = build_report(s, tmp_path / "empty")
    assert info["patients"] == 0 and (tmp_path / "empty" / "summary.md").exists()
