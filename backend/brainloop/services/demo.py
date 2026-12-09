"""Deterministic synthetic demo seeding and guided demonstration feedback.

Vertical slice: synthetic train recordings -> baseline model -> replay of the
adaptation recording -> candidate events -> (demonstration) feedback. All data
is visibly synthetic; no clinical claim is made anywhere in this module.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

from ..config import Settings
from ..eeg.features import FeatureConfig, extract_recording_features
from ..eeg.synthetic import synthetic_demo_recordings
from ..modeling.adaptation import model_record_values
from ..modeling.baseline import train_baseline
from ..persistence.repository import Repository

DEMO_FAMILY = "synthetic-demo"
BASELINE_MODEL_ID = "baseline-synthetic-demo-v1"
ADAPTATION_RECORDING_ID = "synthetic_demo_adaptation"
EVALUATION_RECORDING_ID = "synthetic_demo_evaluation"

# Short-recording evaluation tolerances for the 3-minute synthetic demo files.
# (The SzCORE defaults in metrics.py suit hour-long clinical recordings; using
# them here would merge the two evaluation seizures into one reference event.)
DEMO_EVALUATION_CONFIG: dict[str, float] = {
    "preictal_tolerance_seconds": 5.0,
    "postictal_tolerance_seconds": 5.0,
    "merge_gap_seconds": 5.0,
    "split_long_events_seconds": 60.0,
}
DEMO_EVENT_CONFIG: dict[str, float] = {
    "event_minimum_duration_seconds": 4.0,
    "event_merge_gap_seconds": 2.0,
}

_RECORDING_PLAN = [
    ("synthetic_train_a", 0, "train"),
    ("synthetic_train_b", 1, "train"),
    (ADAPTATION_RECORDING_ID, 2, "adaptation"),
    (EVALUATION_RECORDING_ID, 3, "evaluation"),
]


def ensure_synthetic_recordings(repository: Repository, settings: Settings) -> list[dict[str, Any]]:
    """Generate (deterministically) and persist the four synthetic recordings."""
    recordings = synthetic_demo_recordings(seed=settings.random_seed)
    saved: list[dict[str, Any]] = []
    for recording_id, index, partition in _RECORDING_PLAN:
        recording = recordings[recording_id]
        path = settings.data_dir / "synthetic" / f"{recording_id}.npz"
        recording.save_npz(path)
        repository.save_recording(recording, str(Path(path).resolve()), index, partition, DEMO_FAMILY)
        saved.append({"id": recording_id, "partition": partition, "chronological_index": index})
    return saved


def train_synthetic_baseline(repository: Repository, settings: Settings) -> dict[str, Any]:
    """Train the synthetic baseline from the two train recordings, if absent.

    Subject-independent by construction: train subjects a/b only; the demo
    patient (adaptation/evaluation) subjects are never used for baseline training.
    """
    existing = repository.get_model(BASELINE_MODEL_ID)
    if existing is not None:
        return {"model_id": BASELINE_MODEL_ID, "created": False, "status": existing.status}

    recordings = synthetic_demo_recordings(seed=settings.random_seed)
    feature_config = FeatureConfig(compute_quality=False)
    datasets = [
        extract_recording_features(recordings["synthetic_train_a"], feature_config=feature_config),
        extract_recording_features(recordings["synthetic_train_b"], feature_config=feature_config),
    ]
    artifact_path = settings.artifact_dir / "models" / f"{BASELINE_MODEL_ID}.joblib"
    cache_path = settings.artifact_dir / "models" / f"{BASELINE_MODEL_ID}_training.npz"
    bundle, sampled = train_baseline(
        datasets, BASELINE_MODEL_ID, DEMO_FAMILY, artifact_path, cache_path,
        seed=settings.random_seed,
        extra_config={"evaluation_config": DEMO_EVALUATION_CONFIG, **DEMO_EVENT_CONFIG},
    )
    repository.save_model(
        model_record_values(bundle, artifact_path, cache_path, "active"),
        preserve_existing_status=False,
    )
    repository.activity(
        "model_training",
        f"Synthetic baseline {BASELINE_MODEL_ID} trained from synthetic subjects "
        f"{sorted(set(sampled.subject_ids))} only (demo patient excluded)",
        {"model_id": BASELINE_MODEL_ID, "windows": len(sampled.y)},
    )
    return {"model_id": BASELINE_MODEL_ID, "created": True, "status": "active", "windows": len(sampled.y)}


def apply_demonstration_feedback(repository: Repository, recording_id: str = ADAPTATION_RECORDING_ID) -> dict[str, Any]:
    """Guided-demo feedback for unreviewed events on a *synthetic* recording.

    Labels come from overlap with the synthetic generator's own annotations and
    are stored with source ``demonstration_patient`` (weak weight 0.35) — they
    demonstrate the feedback mechanism and are not patient observations.
    """
    recording_record = repository.get_recording(recording_id)
    if recording_record is None:
        raise KeyError(f"Recording {recording_id!r} not found")
    if not recording_record.is_synthetic:
        raise ValueError("Demonstration feedback is only available for synthetic recordings; real events require human review")
    applied: list[dict[str, Any]] = []
    for event in repository.events(recording_id=recording_id, limit=250):
        if event["latest_feedback"] is not None:
            continue
        overlaps = any(
            event["start_time"] < end and start < event["end_time"]
            for start, end in (tuple(x) for x in recording_record.seizures)
        )
        label = "yes" if overlaps else "no"
        repository.annotate(event["id"], label, "demonstration_patient", notes="Guided demo: label from synthetic generator annotation overlap")
        applied.append({"event_id": event["id"], "label": label})
    repository.activity("feedback", f"Demonstration feedback applied to {len(applied)} event(s) on {recording_id}", {"recording_id": recording_id, "count": len(applied)})
    return {"recording_id": recording_id, "applied": applied, "count": len(applied), "source": "demonstration_patient"}


def seed_demo(repository: Repository, settings: Settings, replay_adaptation: bool = True) -> dict[str, Any]:
    """Idempotent demo seed: recordings + baseline (+ adaptation replay events)."""
    settings.ensure_directories()
    saved = ensure_synthetic_recordings(repository, settings)
    baseline = train_synthetic_baseline(repository, settings)
    replay_summary: dict[str, Any] | None = None
    if replay_adaptation:
        from .replay import replay_recording

        replay_summary = replay_recording(repository, ADAPTATION_RECORDING_ID, model_id=BASELINE_MODEL_ID)
    repository.activity("demo_seed", "Synthetic demo seeded (recordings, baseline, adaptation replay)", {"baseline": baseline})
    return {
        "recordings": saved,
        "baseline": baseline,
        "replay": None if replay_summary is None else {
            "recording_id": replay_summary["recording_id"],
            "model_version_id": replay_summary["model_version_id"],
            "frame_count": replay_summary["frame_count"],
            "event_count": len(replay_summary["events"]),
            "persisted_event_ids": replay_summary["persisted_event_ids"],
        },
        "is_synthetic": True,
        "clinical_data": False,
    }
