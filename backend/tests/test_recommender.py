from app.recommender import recommend


def features(**over):
    base = {"patient_id": 1, "sex": "F", "is_child": False, "is_vip": False, "visits": 3, "ltv": 30000,
            "days_since_last": 200, "categories": ["hygiene"], "segments": ["hygiene_due", "lapsed"],
            "reasons": {"hygiene_due": "гигиена давно", "lapsed": "давно не был"}}
    return base | over


TEMPLATES = [
    {"id": 1, "segment": "hygiene_due", "audience": "any"},
    {"id": 2, "segment": "hygiene_due", "audience": "female"},
    {"id": 3, "segment": "lapsed", "audience": "any"},
    {"id": 4, "segment": "kids_checkup", "audience": "child"},
    {"id": 5, "segment": "lapsed", "audience": "child"},
]


def test_specific_audience_wins_and_order_follows_segments():
    recs = recommend(features(), TEMPLATES)
    assert [r.template_id for r in recs] == [2, 1, 3]
    assert recs[0].reason == "гигиена давно"


def test_audience_mismatch_is_skipped():
    recs = recommend(features(sex="M"), TEMPLATES)
    assert 2 not in [r.template_id for r in recs] and 5 not in [r.template_id for r in recs]


def test_no_segments_no_recommendations():
    assert recommend(features(segments=[], reasons={}), TEMPLATES) == []
