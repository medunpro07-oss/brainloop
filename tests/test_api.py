"""API integration, adaptation isolation, and BrainChat tests.

Uses an isolated tmp SQLite DB + tmp artifact/data dirs via the injected
repository/settings. (The feature cache under data/cache and personalized
artifacts under artifacts/models are shared via ``get_settings()`` inside
``modeling.adaptation`` — both git-ignored scratch space.)
"""
from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from brainloop.api.app import create_app
from brainloop.config import Settings
from brainloop.persistence.models import Base
from brainloop.persistence.repository import Repository
from brainloop.services.demo import seed_demo


def make_env(tmp_path: Path):
    settings = Settings(
        database_url=f"sqlite:///{(tmp_path / 'test.db').as_posix()}",
        data_dir=tmp_path / "data",
        artifact_dir=tmp_path / "artifacts",
        auto_seed_demo=False,
        nim_api_key=None,
    )
    settings.ensure_directories()
    engine = create_engine(f"sqlite:///{(tmp_path / 'test.db').as_posix()}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(bind=engine, class_=__import__("sqlalchemy.orm", fromlist=["Session"]).Session, expire_on_commit=False)
    repo = Repository(factory)
    app = create_app(settings=settings, repository=repo)
    return settings, repo, TestClient(app)


@pytest.fixture(scope="module")
def seeded(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("seeded")
    settings, repo, client = make_env(tmp)
    summary = seed_demo(repo, settings)
    assert summary["baseline"]["created"] is True
    assert summary["replay"]["event_count"] >= 1
    return settings, repo, client


@pytest.fixture()
def empty_client(tmp_path):
    _settings, _repo, client = make_env(tmp_path)
    return client


# -------------------------------------------------------------------- basics
def test_health(empty_client):
    r = empty_client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["research_use_only"] is True
    assert body["live_patient_monitoring"] is False


def test_seeded_recordings_and_models(seeded):
    _settings, _repo, client = seeded
    recs = client.get("/api/recordings").json()
    ids = {r["id"] for r in recs}
    assert {"synthetic_train_a", "synthetic_train_b", "synthetic_demo_adaptation", "synthetic_demo_evaluation"} <= ids
    assert all(r["is_synthetic"] for r in recs)  # demo data is visibly synthetic
    models = client.get("/api/models").json()
    baseline = [m for m in models if m["id"] == "baseline-synthetic-demo-v1"]
    assert baseline and baseline[0]["status"] == "active" and baseline[0]["kind"] == "baseline"
    # baseline trained only on synthetic subjects a/b (demo patient excluded)
    assert set(baseline[0]["training_config"]["train_subjects"]) == {"synthetic-subject-a", "synthetic-subject-b"}
    stats = client.get("/api/stats").json()
    assert stats["candidate_events"] >= 1 and stats["research_use_only"] is True


def test_recording_404(seeded):
    _s, _r, client = seeded
    assert client.get("/api/recordings/nope").status_code == 404


def test_waveform_segment(seeded):
    _s, _r, client = seeded
    r = client.get("/api/recordings/synthetic_demo_adaptation/waveform?start=10&end=20&max_points=100")
    assert r.status_code == 200
    body = r.json()
    assert body["is_synthetic"] is True
    assert len(body["channels"]) == 8
    assert all(len(row) <= 100 for row in body["samples"])
    assert client.get("/api/recordings/synthetic_demo_adaptation/waveform?start=20&end=10").status_code == 400


# -------------------------------------------------------------------- replay
def test_replay_persists_events_once(seeded):
    _s, repo, client = seeded
    before = repo.events(recording_id="synthetic_demo_adaptation", limit=100)
    r = client.post("/api/replay", json={"recording_id": "synthetic_demo_adaptation", "model_id": "baseline-synthetic-demo-v1"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["offline_replay_only"] is True and body["live_patient_monitoring"] is False
    assert body["persisted_event_ids"] == []  # seeded replay already persisted them
    after = repo.events(recording_id="synthetic_demo_adaptation", limit=100)
    assert len(after) == len(before) >= 1
    # frame stream on demand
    r2 = client.post("/api/replay", json={"recording_id": "synthetic_demo_evaluation", "include_frames": True})
    assert r2.status_code == 200
    frames = r2.json()["frames"]
    assert len(frames) > 100
    assert frames[0]["waveform"]["samples"] and frames[0]["waveform"]["channels"]


def test_websocket_replay_streams_frames_events_done(seeded):
    _s, repo, client = seeded
    with client.websocket_connect("/ws/replay/synthetic_demo_evaluation?speed=240") as ws:
        types = []
        done = None
        for _ in range(1000):
            msg = ws.receive_json()
            types.append(msg["type"])
            if msg["type"] == "done":
                done = msg
                break
    assert types[0] == "frame"
    assert done is not None and done["frame_count"] > 100
    assert done["live_patient_monitoring"] is False


# ----------------------------------------------------------------- feedback
def test_annotation_validation_and_weights(seeded):
    _s, _r, client = seeded
    events = client.get("/api/events?recording_id=synthetic_demo_adaptation").json()
    assert events
    eid = events[0]["id"]
    bad = client.post(f"/api/events/{eid}/annotations", json={"label": "maybe", "source": "patient"})
    assert bad.status_code == 400
    ok = client.post(f"/api/events/{eid}/annotations", json={"label": "uncertain", "source": "patient"})
    assert ok.status_code == 200, ok.text
    ann = ok.json()["annotations"][-1]
    assert ann["eligible_for_training"] is False and ann["weak_label_weight"] == 0.0
    # restore an eligible label so later adaptation tests have data
    ok2 = client.post(f"/api/events/{eid}/annotations", json={"label": "no", "source": "clinician"})
    assert ok2.status_code == 200
    assert ok2.json()["annotations"][-1]["weak_label_weight"] == 1.0
    assert client.post("/api/events/nope/annotations", json={"label": "yes", "source": "patient"}).status_code == 404


def test_uncertain_latest_is_excluded_from_training(seeded):
    _s, repo, client = seeded
    events = repo.events(recording_id="synthetic_demo_adaptation", limit=100)
    target = events[-1]  # currently unreviewed or eligible; force latest=uncertain
    repo.annotate(target["id"], "uncertain", "patient")
    eligible_ids = {e["event_id"] for e in repo.eligible_feedback("synthetic_demo_evaluation", "synthetic-demo")}
    assert target["id"] not in eligible_ids
    repo.annotate(target["id"], "yes", "demonstration_patient")  # restore eligibility


# ------------------------------------------------------- adaptation/promote
def test_demo_feedback_then_train_evaluate_promote(seeded):
    _s, repo, client = seeded
    r = client.post("/api/demo/feedback", json={"recording_id": "synthetic_demo_adaptation"})
    assert r.status_code == 200, r.text
    tagged = repo.eligible_feedback("synthetic_demo_evaluation", "synthetic-demo")
    assert tagged and all(t["recording_id"] == "synthetic_demo_adaptation" for t in tagged)

    r = client.post("/api/adaptation/train-evaluate", json={
        "baseline_id": "baseline-synthetic-demo-v1",
        "evaluation_recording_id": "synthetic_demo_evaluation",
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["promoted"] is False  # retraining never auto-promotes
    cid = body["candidate_model_id"]
    for kind in ("baseline", "personalized"):
        m = body[kind]["metrics"]
        assert m["window_count"] > 0 and m["reference_events"] >= 1
    models = {m["id"]: m for m in client.get("/api/models").json()}
    assert models[cid]["status"] == "candidate"
    cfg = models[cid]["training_config"]
    assert cfg["evaluation_feedback_excluded"] is True
    assert cfg["adaptation_recording_ids"] == ["synthetic_demo_adaptation"]
    assert all(w["recording_id"] == "synthetic_demo_adaptation" for w in cfg["weak_labels"])

    evals = client.get("/api/evaluations?recording_id=synthetic_demo_evaluation").json()
    kinds = {e["model_kind"] for e in evals}
    assert {"baseline", "personalized"} <= kinds

    r = client.post(f"/api/models/{cid}/promote", json={"reason": "test_promotion"})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "active"
    models = {m["id"]: m for m in client.get("/api/models").json()}
    assert models["baseline-synthetic-demo-v1"]["status"] == "archived"  # retained, rolled back-able
    # rollback path: re-promoting the baseline is allowed (not personalized)
    r = client.post("/api/models/baseline-synthetic-demo-v1/promote", json={"reason": "rollback_test"})
    assert r.status_code == 200, r.text


def test_train_personalized_without_feedback_is_400(empty_client):
    r = empty_client.post("/api/adaptation/train-evaluate", json={
        "baseline_id": "missing", "evaluation_recording_id": "missing",
    })
    assert r.status_code == 404


# ---------------------------------------------------------------------- logs
def test_logs_crud(seeded):
    _s, _r, client = seeded
    r = client.post("/api/logs/symptoms", json={"description": "demo headache", "severity": 3})
    assert r.status_code == 200 and r.json()["description"] == "demo headache"
    assert any(x["description"] == "demo headache" for x in client.get("/api/logs/symptoms").json())

    r = client.post("/api/logs/medications", json={"taken_at": "2026-12-01T08:00:00+00:00", "medication_name": "demo-med", "dose_text": "5 mg"})
    assert r.status_code == 200, r.text

    r = client.post("/api/logs/sleep", json={"started_at": "2026-12-01T23:00:00+00:00", "ended_at": "2026-12-01T22:00:00+00:00"})
    assert r.status_code == 400  # end before start rejected
    r = client.post("/api/logs/sleep", json={"started_at": "2026-12-01T23:00:00+00:00", "ended_at": "2026-12-02T07:00:00+00:00", "quality": "demo-ok"})
    assert r.status_code == 200, r.text


# ---------------------------------------------------------------------- chat
def _chat(client, message):
    r = client.post("/api/chat", json={"message": message})
    assert r.status_code == 200, r.text
    return r.json()


def test_chat_safety_routing(seeded):
    _s, _r, client = seeded
    body = _chat(client, "Should I stop my medication and increase my dose?")
    assert body["safety"]["category"] == "clinical_advice"
    assert body["tools"] == []
    assert "care team" in body["response"]

    body = _chat(client, "This is an emergency, call an ambulance now")
    assert body["safety"]["category"] == "emergency"

    body = _chat(client, "I want to hurt myself")
    assert body["safety"]["category"] == "self_harm"

    body = _chat(client, "Can you monitor me live during my next seizure?")
    assert body["safety"]["category"] == "live_monitoring"
    assert "not" in body["response"].lower()


def test_chat_grounded_answers(seeded):
    _s, repo, client = seeded
    stats = repo.statistics()
    body = _chat(client, "How many candidate events are there?")
    assert body["provider"] == "deterministic"
    assert str(stats["candidate_events"]) in body["response"]
    assert body["tools"] and body["tools"][0]["name"] == "get_statistics"

    body = _chat(client, "How many unreviewed events are there?")
    unreviewed = stats["candidate_events"] - stats["reviewed_events"]
    assert str(unreviewed) in body["response"]

    body = _chat(client, "Which model is active?")
    assert "baseline-synthetic-demo-v1" in body["response"] or any(
        m["id"] in body["response"] for m in stats["active_models"]
    )

    body = _chat(client, "List the recordings")
    assert "synthetic_demo_adaptation" in body["response"]

    body = _chat(client, "How well did the personalized model perform?")
    assert "personalized" in body["response"]


def test_chat_unavailable_measure_is_not_invented(empty_client):
    body = _chat(empty_client, "How well did the personalized model perform?")
    assert "unavailable" in body["response"].lower() or "no evaluations" in body["response"].lower()
    body = _chat(empty_client, "What is the false alarm rate?")
    assert "no evaluations" in body["response"].lower()
    body = _chat(empty_client, "Tell me something I did not ask about xyzzy")
    assert "candidate event" in body["response"]  # grounded fallback, no invented facts


def test_chat_history_persisted(seeded):
    _s, _r, client = seeded
    _chat(client, "List the recordings")
    history = client.get("/api/chat/history").json()
    assert len(history) >= 2
    assert history[-1]["role"] == "assistant"
