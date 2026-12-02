"""Изолированное сравнение контекстов, срез Ильфа 30.09.2026."""
import argparse
import asyncio
import copy
import json
import os
import random
import re
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from statistics import median
from time import perf_counter

import httpx

from app.catalog import classify
from app.comment_segmentation import _admit_segment, _payload
from app.db import SessionLocal
from app.decision import _SEEDED_TEMPLATE_INTENTS, DECISION_URL
from app.history_evidence import assess_history
from app.profiles import begin_read_snapshot, load_histories, vip_threshold
from app.recommender import select_outreach
from app.routes.templates import outreach_catalog
from app.segments import SEGMENTS, build_profile

CUTOFF = date(2026, 9, 30)
MODEL_TOPICS = {"unfinished", "implant_control", "ortho_missed", "hygiene_due"}
SIGNAL = re.compile(r"\b(?:не|нет|если|отмен[а-я]*|отказ[а-я]*|возможн[а-я]*)\b")
CONTROLS = [
    ("S01", ["рекомендована профессиональная гигиена"], ["diagnostics"], "unfinished", "hygiene_due"),
    ("S02", ["гигиена выполнена", "новая гигиена не требуется"], ["hygiene"], "hygiene_due", "none"),
    ("S03", ["контроль импланта отменен"], ["implant"], "implant_control", "none"),
    ("S04", ["рекомендована ортодонтическая коррекция"], ["ortho"], "lapsed", "ortho_missed"),
    ("S05", ["не завершено лечение каналов", "рекомендовано продолжить"], ["therapy"], "hygiene_due", "unfinished"),
    ("S06", ["гигиена только если выявят налет"], ["diagnostics"], "hygiene_due", "none"),
]


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def template_case(profile, catalog):
    if profile.review or not profile.segment:
        return None
    selected = select_outreach(profile, catalog)
    by_id = {t["id"]: t for t in catalog}
    choices = {
        str(r.template_id): _SEEDED_TEMPLATE_INTENTS.get(
            (by_id[r.template_id]["code"], by_id[r.template_id]["segment"], by_id[r.template_id]["audience"])
        )
        for r in selected.recommendations
    }
    if len(choices) < 2:
        return None
    if None in choices.values() or len(set(choices.values())) != len(choices):
        return {"ineligible": True}
    trigger = profile.triggers[0]
    evidence = trigger.evidence
    state = {
        "facts": {
            "event_category": classify(evidence.service) if evidence and evidence.service else None,
            "days_since_event": trigger.days,
            "days_until_due": (evidence.due_date - CUTOFF).days if evidence and evidence.due_date else None,
            "days_since_last_visit": profile.days_since_last,
        },
        "crm": {
            "primary_segment": profile.segment,
            "primary_topic": SEGMENTS[profile.segment].title,
            "behavior_segment": profile.rfm,
            "eligible_audiences": sorted({by_id[int(key)]["audience"] for key in choices}),
        },
    }
    payload = {"state": state, "questions": {"template": {
        "type": "choice",
        "instructions": (
            "Выбери формулировку только для подтвержденного повода CRM. "
            "Оцени тон и предлагаемое действие по известным фактам. "
            "Если ни один из вариантов не годится, выбери review."
        ),
        "criteria": choices | {"review": "Требуется сверка уместности всех предложенных вариантов."},
    }}}
    return {"baseline": next(iter(choices)), "payload": payload}


def prepare(out):
    if (out / "cases.json").exists() or (out / "responses.jsonl").exists():
        raise SystemExit("Use a new directory for a new sample")
    if not os.getenv("ILFA_DATABASE_URL"):
        raise SystemExit("Point ILFA_DATABASE_URL to an isolated snapshot")
    rng = random.Random(20261202)
    comments = defaultdict(list)
    drafts = defaultdict(list)
    counts = Counter()
    lookup = {}
    with SessionLocal() as session:
        if session.connection().dialect.name == "sqlite":
            session.connection().exec_driver_sql("PRAGMA query_only=ON")
        begin_read_snapshot(session)
        histories = load_histories(session, cutoff=CUTOFF)
        catalog = outreach_catalog(session)
        by_template_id = {str(template["id"]): template for template in catalog}
        vip = vip_threshold(session, cutoff=CUTOFF)
        counts["profiles"] = len(histories)
        counts["active_eligible_templates"] = len(catalog)
        for h in histories:
            p = build_profile(h, CUTOFF, vip, include_triggers=False)
            assess_history(h, p, CUTOFF)
            tc = template_case(p, catalog)
            if tc and tc.get("ineligible"):
                counts["template_missing_distinct_descriptions"] += 1
            elif tc:
                counts["template_multiple_same_reason"] += 1
                drafts[p.segment].append((h.patient_id, tc))
            if any(v.identity_review for v in h.visits) or len({v.sex for v in h.visits if v.sex in {"M", "F"}}) > 1:
                continue
            focus = next((v for v in reversed(h.visits) if v.comment), None)
            if focus is None:
                continue
            counts["has_comment"] += 1
            payload = _payload(h, focus, p)
            if payload is None:
                counts["comment_context_empty"] += 1
                continue
            if SIGNAL.search(" ".join(payload["state"]["comment_clauses"])):
                group = "context_marker"
            elif p.review:
                group = "manual_review"
            elif p.segment in MODEL_TOPICS:
                group = "known_rule_topic"
            else:
                group = "other_rule_topic"
            counts["comment_" + group] += 1
            baseline = p.segment if p.review is None and p.segment in MODEL_TOPICS else "none"
            comments[group].append((h.patient_id, focus.number, {"payload": payload, "baseline": baseline}))

    cases = []
    for group, candidates in sorted(comments.items()):
        for pid, visit_num, case in rng.sample(candidates, min(3, len(candidates))):
            tag = f"C{len(cases)+1:02d}"
            lookup[tag] = {"patient_id": pid, "visit_number": visit_num}
            cases.append(case | {"id": tag, "task": "segment", "group": group})
    used = {ref["patient_id"] for ref in lookup.values()}
    draft_number = 0
    for group, candidates in sorted(drafts.items()):
        counts["template_topic_" + group] = len(candidates)
        candidates = [row for row in candidates if row[0] not in used]
        for pid, case in rng.sample(candidates, min(3, len(candidates))):
            draft_number += 1
            tag = f"T{draft_number:02d}"
            lookup[tag] = {"patient_id": pid}
            cases.append(case | {"id": tag, "task": "template", "group": group})

    question = next(case["payload"]["questions"] for case in cases if case["task"] == "segment")
    for tag, clauses, category, rule, label in CONTROLS:
        cases.append({
            "id": tag, "task": "segment", "group": "synthetic_control", "expected": label, "baseline": rule,
            "payload": {"state": {
                "comment_clauses": clauses, "services_at_visit": category, "related_visits": [],
                "crm": {"behavior_segment": "episodic", "primary_segment": rule, "segments": {rule: 210}},
            }, "questions": question},
        })
    write_json(out / "cases.json", cases)
    write_json(out / "case-lookup.private.json", lookup)
    blind = [
        {"id": c["id"], "task": c["task"], "label": None, "acceptable_template_ids": [],
         "preferred_template_id": None, "evidence_ref": None, "reason": None}
        for c in cases if "expected" not in c
    ]
    write_json(out / "labels.blank.json", blind)
    write_json(out / "archive-counts.json", counts)
    review = []
    for case in cases:
        if "expected" in case:
            continue
        choices = dict(sorted(case["payload"]["questions"][case["task"]]["criteria"].items()))
        row = {"id": case["id"], "task": case["task"], "choices": choices}
        if case["task"] == "template":
            row["templates"] = {
                key: {"title": by_template_id[key]["title"], "body": by_template_id[key]["body"]}
                for key in choices if key in by_template_id
            }
        review.append(row)
    write_json(out / "review-candidates.json", review)
    print(json.dumps({"archive": counts, "sample": dict(Counter(c["task"] for c in cases))}, ensure_ascii=False))


async def execute(out):
    cases = json.loads((out / "cases.json").read_text())
    datafile = out / "responses.jsonl"
    completed = set()
    if datafile.exists():
        completed = {(r["id"], r["variant"]) for line in datafile.read_text().splitlines()
                     if (r := json.loads(line)).get("error") is None}
    async with httpx.AsyncClient(timeout=45, trust_env=False) as client:
        for case in cases:
            task = case["task"]
            variants = ("graph", "graph_crm") if task == "segment" else ("graph_crm_candidates",)
            for variant in variants:
                if (case["id"], variant) in completed:
                    continue
                payload = copy.deepcopy(case["payload"])
                if variant == "graph":
                    del payload["state"]["crm"]
                started = perf_counter()
                result = {"id": case["id"], "task": task, "group": case["group"], "variant": variant,
                          "baseline": case["baseline"], "expected": case.get("expected")}
                try:
                    async with asyncio.timeout(45):
                        response = await client.post(DECISION_URL, json=payload)
                        response.raise_for_status()
                    body = response.json()
                    answer = body["answers"][task]["choice"]
                    if answer not in payload["questions"][task]["criteria"]:
                        raise ValueError("choice outside criteria")
                    result.update(choice=answer, input_tokens=body.get("usage", {}).get("input_tokens"))
                except (httpx.HTTPError, TimeoutError, KeyError, TypeError, ValueError) as exc:
                    result["error"] = type(exc).__name__
                result["ms"] = round((perf_counter() - started) * 1000)
                with datafile.open("a") as file:
                    file.write(json.dumps(result, ensure_ascii=False) + "\n")
                print(json.dumps(result, ensure_ascii=False), flush=True)


def summarize(out):
    cases = json.loads((out / "cases.json").read_text())
    labels_file = out / "labels.json"
    labels = {row["id"]: row for row in json.loads(labels_file.read_text())} if labels_file.exists() else {}
    answers = {}
    for line in (out / "responses.jsonl").read_text().splitlines():
        response = json.loads(line)
        key = response["id"], response["variant"]
        if "choice" in response or key not in answers:
            answers[key] = response

    results = defaultdict(Counter)
    durations = defaultdict(list)
    for case in cases:
        task = case["task"]
        label = labels.get(case["id"], {})
        expected = case.get("expected") or label.get("label")
        acceptable = set(map(str, label.get("acceptable_template_ids", ()))) if task == "template" else set()
        if expected:
            acceptable.add(expected)
        variants = ("graph", "graph_crm", "graph_crm_checked") if task == "segment" else ("graph_crm_candidates",)
        group = "control" if "expected" in case else "archive"
        for variant in ("rules", *variants):
            stats = results[task, group, variant]
            raw_variant = "graph_crm" if variant == "graph_crm_checked" else variant
            response = answers.get((case["id"], raw_variant), {})
            choice = case["baseline"] if variant == "rules" else response.get("choice")
            stats["cases"] += 1
            if choice is None:
                stats["errors" if response else "pending"] += 1
                continue
            if variant == "graph_crm_checked":
                choice = _admit_segment(case["payload"]["state"], choice) or "none"
            stats["answers"] += 1
            stats["review_or_none"] += choice in {"review", "none"}
            stats["different_from_rules"] += choice != case["baseline"]
            if acceptable:
                stats["labelled_answers"] += 1
                stats["matches_label"] += choice in acceptable
                if task == "segment":
                    stats["false_additions"] += expected == "none" and choice != "none"
                    stats["missed_explicit"] += expected != "none" and choice == "none"
                elif label.get("preferred_template_id"):
                    stats["with_preference"] += 1
                    stats["matches_preference"] += choice == str(label["preferred_template_id"])
            if variant not in {"rules", "graph_crm_checked"}:
                durations[task, group, variant].append(response["ms"])
    print(json.dumps({
        "/".join(key): dict(stats) | ({"p50_ms": median(durations[key])} if durations[key] else {})
        for key, stats in results.items()
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=("prepare", "run", "summarize"))
    parser.add_argument("directory", type=Path)
    options = parser.parse_args()
    if options.action == "prepare":
        prepare(options.directory)
    elif options.action == "run":
        asyncio.run(execute(options.directory))
    else:
        summarize(options.directory)
