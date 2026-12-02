"""Ссылки в документации ведут на существующие файлы — картинки и документы не теряются при переименованиях."""

import re
from pathlib import Path
from urllib.parse import unquote

import pytest

ROOT = Path(__file__).resolve().parents[2]
DOCS = [ROOT / "README.md", ROOT / "analytics" / "README.md", ROOT / "data" / "README.md",
        *sorted((ROOT / "docs").glob("*.md"))]
LINK = re.compile(r"!?\[[^\]]*\]\((<[^>]+>|[^)\s]+)\)")  # и [x](<путь с пробелами>)
EXTERNAL = re.compile(r"^([a-z]+:|#)")


@pytest.mark.parametrize("doc", DOCS, ids=lambda p: str(p.relative_to(ROOT)))
def test_relative_links_exist(doc):
    targets = [unquote(t.strip("<>")) for t in LINK.findall(doc.read_text(encoding="utf-8"))]
    missing = [t for t in targets if not EXTERNAL.match(t) and not (doc.parent / t.split("#")[0]).exists()]
    assert not missing, f"{doc.relative_to(ROOT)}: битые ссылки {missing}"


def test_readme_shows_screenshots():
    shots = set(re.findall(r"docs/screenshots/[\w-]+\.png", (ROOT / "README.md").read_text(encoding="utf-8")))
    assert len(shots) >= 4


def test_link_pattern_handles_spaces_and_encoding(tmp_path):
    md = "![a](<docs/a b.png>) [b](docs/c%20d.md) [c](https://x.y) [d](#раздел)"
    targets = [unquote(t.strip("<>")) for t in LINK.findall(md)]
    assert targets == ["docs/a b.png", "docs/c d.md", "https://x.y", "#раздел"]


def test_frontend_works_offline():
    """Интерфейс не тянет ресурсы с чужих серверов: показ на защите не зависит от интернета."""
    front = ROOT / "frontend"
    sources = [front / "index.html", *(front / "src").rglob("*.ts"), *(front / "src").rglob("*.tsx"),
               *(front / "src").rglob("*.css")]
    remote = re.compile(r"""(src|href|url|import)\s*[=(]?\s*["']?https?://|from\s+["']https?://""")
    external = [str(p.relative_to(front)) for p in sources if remote.search(p.read_text(encoding="utf-8"))]
    assert not external, f"внешние ресурсы в {external}"
    css = (front / "src" / "index.css").read_text(encoding="utf-8")
    # шрифты лежат в src/assets и собираются вместе с приложением: в /assets они доступны при любой настройке сервера
    fonts = re.findall(r'url\("(\./assets/fonts/[^"]+)"\)', css)
    assert len(fonts) == 4 and all((front / "src" / f).exists() for f in fonts)
    assert "/fonts/" not in (front / "index.html").read_text(encoding="utf-8")  # ссылок мимо сборки не осталось
    assert (front / "src" / "assets" / "fonts" / "OFL.txt").exists()  # лицензия шрифта рядом с файлами
