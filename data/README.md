# Данные

Сюда кладутся выгрузки клиники. В git они **не коммитятся** (см. `.gitignore`), архив передаётся внутри команды отдельно.

```
data/
├── raw/anonymized/Визит № *.xls   # распакованный anonymized.rar (8652 файла)
└── ilfa.db                         # SQLite-база, создаётся импортом
```

Собрать базу: `cd backend && uv run python -m app.cli import ../data/raw`
