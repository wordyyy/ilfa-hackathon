"""Ссылки в документации ведут на существующие файлы — картинки и документы не теряются при переименованиях."""

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
DOCS = [ROOT / "README.md", ROOT / "analytics" / "README.md", ROOT / "data" / "README.md",
        *sorted((ROOT / "docs").glob("*.md"))]
LINK = re.compile(r"!?\[[^\]]*\]\(([^)\s]+)\)")
EXTERNAL = re.compile(r"^([a-z]+:|#)")


@pytest.mark.parametrize("doc", DOCS, ids=lambda p: str(p.relative_to(ROOT)))
def test_relative_links_exist(doc):
    missing = [t for t in LINK.findall(doc.read_text(encoding="utf-8"))
               if not EXTERNAL.match(t) and not (doc.parent / t.split("#")[0]).exists()]
    assert not missing, f"{doc.relative_to(ROOT)}: битые ссылки {missing}"


def test_readme_shows_screenshots():
    shots = set(re.findall(r"docs/screenshots/[\w-]+\.png", (ROOT / "README.md").read_text(encoding="utf-8")))
    assert len(shots) >= 4
