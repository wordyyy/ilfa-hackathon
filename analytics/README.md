# Аналитика и модель подбора шаблонов

Здесь живут исследование данных (ноутбуки, скрипты) и локальная модель, которая выбирает шаблон сообщения для пациента.

Данные: `data/ilfa.db` (как собрать и прочитать — в корневом README).

## Датасет для обучения

```bash
cd backend && uv run python -m app.cli export-features            # → data/features.csv
uv run python -m app.cli export-features --cutoff 2026-04-01 --horizon 60 --out ../data/features-04.csv
```

Одна строка — один пациент на **дату среза**. Признаки считаются только по визитам до среза включительно, метка — что было после, поэтому будущее в признаки не протекает. По умолчанию срез = последняя дата в данных − горизонт (сейчас 2026-07-02), чтобы у каждой строки была честная метка.

| Колонка | Смысл |
|---|---|
| `patient_id`, `cutoff` | Пациент и дата среза |
| `sex`, `is_child`, `is_vip` | Пол (`M`/`F`/пусто), ребёнок по детским услугам, топ-10 % по LTV на дату среза |
| `visits`, `paid_visits`, `ltv`, `days_since_last` | Визиты (всего и оплаченные), выручка, дней с последнего визита |
| `segment`, `segments` | Главный повод связаться и все поводы через `;` (как в очереди CRM) |
| `cat_*` | Были ли услуги направления: гигиена, ортодонтия, имплантация… |
| `returned_<N>d` | **Метка:** был ли визит в течение N дней после среза |
| `days_to_next_visit` | Через сколько дней пришёл (пусто, если не пришёл) |

На текущей выгрузке: 1563 пациента, за 90 дней вернулись 31 %. Совет: сделайте несколько срезов (`--cutoff 2026-03-01`, `2026-04-01`, `2026-05-01`) и проверяйте модель на более позднем срезе, чем обучали, — это честная валидация по времени.

## Как подключить модель к CRM

Точка подключения — функция `recommend` в [`backend/app/recommender.py`](../backend/app/recommender.py). Сейчас там правила-заглушка. Замените её тело своей моделью, сохранив сигнатуру, — API и интерфейс менять не нужно.

```python
def recommend(features: dict, templates: list[dict], top: int = 3) -> list[Recommendation]: ...
```

**Вход `features`** (собирается из истории пациента функцией `features_of`):

```json
{
  "patient_id": 56, "sex": "M", "is_child": false, "is_vip": true,
  "visits": 23, "ltv": 319250.0, "days_since_last": 111,
  "categories": ["diagnostics", "ortho", "therapy"],
  "segments": ["unfinished", "vip_cooling", "hygiene_due"],
  "reasons": {"unfinished": "в последний визит 11.06.2026: «…»", "vip_cooling": "…", "hygiene_due": "…"}
}
```

`segments` — поводы связаться, отсортированы по важности (правила в `backend/app/segments.py`).

**Вход `templates`** — активные шаблоны: `{"id", "segment", "audience", "title", "body", "active", "code"}`. Аудитории: `any`, `adult`, `child`, `female`, `male`, `vip`.

**Выход** — до `top` объектов `Recommendation(template_id, score, reason)`, лучшие первыми. `score` от 0 до 1 показывается менеджеру в процентах, `reason` — как объяснение выбора.

Проверить, что контракт не сломан: `cd backend && uv run pytest tests/test_recommender.py tests/test_api_outreach.py`.

Журнал отправок (`communications`) со временем даст разметку «написали → пациент вернулся» для обучения на реальных откликах.
