# Данные

Сюда кладутся выгрузки клиники. В git они **не коммитятся** (см. `.gitignore`), архив передаётся внутри команды отдельно.

```
data/
├── raw/anonymized/Визит № *.xls   # распакованный anonymized.rar (8652 файла)
└── ilfa.db                         # SQLite-база, создаётся импортом
```

Распаковать (из корня репозитория; на Linux вместо `tar` — `unar` или `7z`):

```bash
mkdir -p data/raw && tar -xf /путь/к/anonymized.rar -C data/raw
```

Windows (cmd или PowerShell):

```bat
mkdir data\raw
tar -xf C:\путь\к\anonymized.rar -C data\raw
```

Собрать базу: `cd backend && uv run python -m app.cli import ../data/raw`

После обновления CRM выгрузки можно загрузить повторно: визиты обновятся (например, имена врачей приведутся к одному написанию), дубли не появятся.
