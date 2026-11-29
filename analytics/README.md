# Аналитика и модель подбора шаблонов

Здесь живут исследование данных (ноутбуки, скрипты) и локальная модель, которая выбирает шаблон сообщения для пациента.

Данные: `data/ilfa.db` (как собрать и прочитать — в корневом README).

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
