import asyncio
import json
from functools import partial

import httpx
import pytest

from app import decision
from app.default_templates import DEFAULT_TEMPLATES

FEATURES = {
    "patient_id": 987654,
    "first_name": "PRIVATE_PATIENT",
    "main_doctor": "PRIVATE_DOCTOR",
    "visit_number": "PRIVATE_VISIT",
    "last_visit": "2025-03-19",
    "comment": "PRIVATE_COMMENT",
    "sex": "F",
    "is_child": False,
    "is_vip": False,
    "segments": ["hygiene_due", "lapsed", "PRIVATE_SEGMENT"],
    "categories": ["hygiene", "PRIVATE_SERVICE"],
    "days_since_last": 230,
    "days_by_reason": {"hygiene_due": 410, "lapsed": 230, "PRIVATE_SEGMENT": 100},
    "reasons": {"hygiene_due": "PRIVATE_REASON_HYGIENE", "lapsed": "PRIVATE_REASON_LAPSED"},
}
TEMPLATES = [
    {"id": 1, "segment": "hygiene_due", "audience": "any", "title": "PRIVATE_TITLE", "body": "PRIVATE_BODY"},
    {"id": 2, "segment": "hygiene_due", "audience": "female"},
    {"id": 3, "segment": "lapsed", "audience": "any"},
    {"id": 4, "segment": "lapsed", "audience": "child"},
]
VALID_ANSWER = {"type": "choice", "choice": "1", "probabilities": {"1": 0.6, "2": 0.15, "3": 0.2, "review": 0.05}}


@pytest.fixture
def mock_model(monkeypatch):
    monkeypatch.setenv("ILFA_DECISION_ENABLED", "true")
    monkeypatch.delenv("ILFA_DECISION_URL", raising=False)
    client = httpx.AsyncClient

    def install(handler):
        monkeypatch.setattr(decision.httpx, "AsyncClient", partial(client, transport=httpx.MockTransport(handler)))

    return install


def response(answer):
    return httpx.Response(200, json={"answers": {"template": answer}})


def test_model_sees_five_eligible_options_and_only_allowlisted_state(mock_model):
    extra_templates = [{"id": i, "segment": "lapsed", "audience": "any"} for i in range(5, 9)]

    def handler(request):
        assert request.method == "POST"
        assert str(request.url) == "http://decision:9931/v1/systemone"
        payload = json.loads(request.content)
        assert payload["state"] == {
            "segments": ["hygiene_due", "lapsed"], "categories": ["hygiene"], "days_since_last": 230,
            "days_by_reason": {"hygiene_due": 410, "lapsed": 230},
        }
        assert set(payload["questions"]) == {"template"}
        question = payload["questions"]["template"]
        assert question["type"] == "choice"
        assert set(question["criteria"]) == {"1", "2", "3", "5", "6", "review"}
        assert all(question["criteria"].values())
        assert b"PRIVATE_" not in request.content
        assert b"987654" not in request.content
        assert b"2025-03-19" not in request.content
        return response({"type": "choice", "choice": "6", "probabilities": {
            "1": 0.09, "2": 0.1, "3": 0.2, "5": 0.01, "6": 0.5, "review": 0.1,
        }})

    mock_model(handler)
    result = asyncio.run(decision.choose_templates(FEATURES, TEMPLATES + extra_templates))
    assert result.source == "kev-4b"
    assert not result.needs_review
    assert result.duration_ms >= 0
    assert [(r.template_id, r.score) for r in result.recommendations] == [(6, 0.5), (3, 0.2), (2, 0.1)]
    assert result.recommendations[0].reason == "PRIVATE_REASON_LAPSED"


def test_model_sees_curated_intents_and_static_descriptions_for_custom_templates(mock_model):
    seeded = {template["code"]: template for template in DEFAULT_TEMPLATES}
    templates = [
        seeded["hygiene_any"] | {"id": 1, "title": "PRIVATE_TITLE", "body": "PRIVATE_BODY"},
        seeded["hygiene_female"] | {"id": 2},
        {"id": 3, "code": "PRIVATE_CODE", "segment": "hygiene_due", "audience": "any"},
        seeded["lapsed_any"] | {"id": 4, "segment": "hygiene_due"},
    ]

    def handler(request):
        criteria = json.loads(request.content)["questions"]["template"]["criteria"]
        assert "профилактической чистке" in criteria["1"]
        assert "для удаления налёта" in criteria["2"]
        assert criteria["3"] == criteria["4"] == "Пора на гигиену. Аудитория — Все."
        for value in (b"hygiene_any", b"hygiene_female", b"lapsed_any", b"PRIVATE_"):
            assert value not in request.content
        return response({"choice": "review"})

    mock_model(handler)
    assert asyncio.run(decision.choose_templates(FEATURES, templates)).needs_review


def test_review_choice_returns_no_ready_templates(mock_model):
    mock_model(lambda request: response({"choice": "review"}))
    result = asyncio.run(decision.choose_templates(FEATURES, TEMPLATES))
    assert result.source == "kev-4b"
    assert result.needs_review
    assert result.recommendations == []


@pytest.mark.parametrize("count", [0, 1, len(TEMPLATES)])
def test_model_is_skipped_when_disabled_or_fewer_than_two_candidates(mock_model, monkeypatch, count):
    if count == len(TEMPLATES):
        monkeypatch.delenv("ILFA_DECISION_ENABLED")

    def unexpected_request(request):
        pytest.fail("Decision request should have been skipped")

    mock_model(unexpected_request)
    result = asyncio.run(decision.choose_templates(FEATURES, TEMPLATES[:count]))
    assert result.source == "rules"
    assert not result.needs_review
    assert [r.template_id for r in result.recommendations] == {0: [], 1: [1], len(TEMPLATES): [2, 1, 3]}[count]


@pytest.mark.parametrize("answer", [
    {},
    VALID_ANSWER | {"choice": "99"},
    VALID_ANSWER | {"choice": 1},
    VALID_ANSWER | {"choice": "2"},
    VALID_ANSWER | {"probabilities": {"1": 0.6, "2": 0.4}},
    VALID_ANSWER | {"probabilities": {"1": 0.6, "2": 0.15, "3": 0.2, "99": 0.05}},
    VALID_ANSWER | {"probabilities": {"1": True, "2": 0, "3": 0, "review": 0}},
    VALID_ANSWER | {"probabilities": {"1": 0.1, "2": 0.1, "3": 0.1, "review": 0.1}},
])
def test_invalid_model_answer_uses_rules(mock_model, answer):
    mock_model(lambda request: response(answer))
    result = asyncio.run(decision.choose_templates(FEATURES, TEMPLATES))
    assert result.source == "rules"
    assert not result.needs_review
    assert [r.template_id for r in result.recommendations] == [2, 1, 3]


@pytest.mark.parametrize("mode", ["connection", "status", "json"])
def test_model_failure_does_not_retry(mock_model, mode):
    calls = []

    def handler(request):
        calls.append(request)
        if mode == "connection":
            raise httpx.ConnectError("No server", request=request)
        if mode == "status":
            return httpx.Response(503)
        return httpx.Response(200, content="invalid JSON")

    mock_model(handler)
    result = asyncio.run(decision.choose_templates(FEATURES, TEMPLATES))
    assert len(calls) == 1
    assert result.source == "rules"
    assert [r.template_id for r in result.recommendations] == [2, 1, 3]


def test_model_slot_is_nonblocking(mock_model):
    async def verify_concurrency():
        started = asyncio.Event()
        release = asyncio.Event()
        calls = []

        async def handler(request):
            calls.append(request)
            started.set()
            await release.wait()
            return response(VALID_ANSWER)

        mock_model(handler)
        first = asyncio.create_task(decision.choose_templates(FEATURES, TEMPLATES))
        try:
            await asyncio.wait_for(started.wait(), timeout=0.5)
            second = await asyncio.wait_for(decision.choose_templates(FEATURES, TEMPLATES), timeout=0.5)
            assert second.source == "rules"
            assert not first.done()
            assert len(calls) == 1
        finally:
            release.set()
            assert (await first).source == "kev-4b"

    asyncio.run(verify_concurrency())


def test_deadline_covers_response_body_and_releases_model_slot(mock_model, monkeypatch, caplog):
    monkeypatch.setattr(decision, "DECISION_TIMEOUT", 0.07)
    caplog.set_level("INFO", logger="uvicorn.error.ilfa.decision")
    calls = []

    class SlowBody(httpx.AsyncByteStream):
        async def __aiter__(self):
            await asyncio.sleep(0.05)
            yield response(VALID_ANSWER).content

    async def handler(request):
        calls.append(request)
        if len(calls) == 1:
            await asyncio.sleep(0.05)
            return httpx.Response(200, stream=SlowBody())
        return response(VALID_ANSWER)

    mock_model(handler)
    result = asyncio.run(decision.choose_templates(FEATURES, TEMPLATES))
    assert result.source == "rules"
    assert "outcome=timeout" in caplog.text
    assert len(calls) == 1
    assert asyncio.run(decision.choose_templates(FEATURES, TEMPLATES)).source == "kev-4b"
