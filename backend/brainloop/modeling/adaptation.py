"""Feedback-driven personalization with chronological, untouched evaluation."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np

from ..config import get_settings
from ..eeg.features import extract_recording_features, window_bounds
from ..eeg.types import EEGRecording, FeatureDataset
from ..persistence.repository import Repository
from .baseline import ModelBundle, fit_pipeline
from .metrics import EvaluationConfig, evaluate_model
from .validation import EVALUATION_KIND_FINAL_CROSS_SUBJECT, validate_experiment_partitions

FEATURE_CACHE_SCHEMA_VERSION = 2


def _content_digest(recording: EEGRecording) -> str:
    """BL-006 content identity: hash of the actual samples + sfreq/shape."""
    digest = hashlib.sha256()
    digest.update(str(recording.data.shape).encode())
    digest.update(str(recording.sfreq).encode())
    digest.update(recording.data.tobytes())
    return digest.hexdigest()


def feature_cache_path(recording: EEGRecording, model: ModelBundle) -> Path:
    """BL-006: cache key covers content, annotations (→ labels), sampling rate,
    channels, preprocessing/feature configs, and the cache schema version, so
    any input change yields a different path instead of a stale hit."""
    signature = json.dumps({
        "schema": FEATURE_CACHE_SCHEMA_VERSION,
        "recording_id": recording.recording_id,
        "content_sha256": _content_digest(recording),
        "sfreq": recording.sfreq,
        "channels": recording.channel_names,
        "seizures": [list(interval) for interval in recording.seizures],
        "preprocess": model.preprocess_config.as_dict(),
        "features": model.feature_config.as_dict(),
    }, sort_keys=True)
    digest = hashlib.sha256(signature.encode()).hexdigest()[:16]
    return get_settings().data_dir / "cache" / f"{recording.recording_id}_{digest}_features.npz"


def features_for_recording(recording: EEGRecording, model: ModelBundle, use_cache: bool = True) -> FeatureDataset:
    if recording.channel_names != model.channel_names:
        raise ValueError(f"Recording channels do not exactly match model {model.model_id}; explicit remapping is required")
    path = feature_cache_path(recording, model)
    if use_cache and path.exists():
        cached = FeatureDataset.load_npz(path)
        # BL-006: verify cached feature/label compatibility before trusting it.
        expected_windows = len(list(window_bounds(recording.data.shape[1], recording.sfreq, model.feature_config)))
        compatible = (
            cached.feature_names == model.feature_names
            and cached.channel_names == recording.channel_names
            and len(cached.y) == expected_windows
            and all(rid == recording.recording_id for rid in cached.recording_ids)
            and all(sid == recording.subject_id for sid in cached.subject_ids)
        )
        if compatible:
            return cached
    dataset = extract_recording_features(recording, model.preprocess_config, model.feature_config)
    dataset.save_npz(path)
    return dataset


def model_record_values(bundle: ModelBundle, artifact_path: str | Path, cache_path: str | Path | None, status: str, parent_id: str | None = None) -> dict[str, Any]:
    return {
        "id": bundle.model_id, "parent_id": parent_id, "family": bundle.family, "kind": bundle.kind,
        "status": status, "artifact_path": str(Path(artifact_path).resolve()),
        "training_cache_path": str(Path(cache_path).resolve()) if cache_path else None,
        "threshold": bundle.threshold, "channels": bundle.channel_names,
        "feature_names": bundle.feature_names, "preprocess_config": bundle.preprocess_config.as_dict(),
        "feature_config": bundle.feature_config.as_dict(), "training_config": bundle.training_config,
    }


def _representative_baseline(cache: FeatureDataset, seed: int, maximum: int = 2000) -> tuple[np.ndarray, np.ndarray]:
    if len(cache.y) <= maximum:
        return cache.X, cache.y
    rng = np.random.default_rng(seed)
    selected: list[int] = []
    for label in (0, 1):
        candidates = np.flatnonzero(cache.y == label)
        quota = round(maximum * len(candidates) / len(cache.y))
        selected.extend(rng.choice(candidates, size=min(len(candidates), quota), replace=False).tolist())
    indices = np.sort(np.asarray(selected))
    return cache.X[indices], cache.y[indices]


def _event_rows(dataset: FeatureDataset, start: float, end: float, maximum: int = 30) -> np.ndarray:
    indices = np.flatnonzero((dataset.starts < end) & (dataset.ends > start))
    if len(indices) > maximum:
        indices = indices[np.linspace(0, len(indices) - 1, maximum).round().astype(int)]
    return indices


def train_and_evaluate_personalized(
    repository: Repository,
    baseline_id: str,
    evaluation_recording_id: str,
    seed: int = 20261205,
    evaluation_kind: str = EVALUATION_KIND_FINAL_CROSS_SUBJECT,
) -> dict[str, Any]:
    baseline_record = repository.get_model(baseline_id)
    evaluation_recording_record = repository.get_recording(evaluation_recording_id)
    if baseline_record is None or evaluation_recording_record is None:
        raise KeyError("Baseline model or evaluation recording not found")
    if baseline_record.family != evaluation_recording_record.model_family:
        raise ValueError("Evaluation recording and baseline model families differ")
    # BL-004: personalization subject = evaluation recording's subject; feedback
    # from any other subject is never combined, however similar the family name.
    feedback = repository.eligible_feedback(
        evaluation_recording_id, baseline_record.family, subject_id=evaluation_recording_record.subject_id
    )
    baseline = ModelBundle.load(baseline_record.artifact_path)
    # BL-001: centralized partition validation BEFORE any training or artifact
    # writes (and before the empty-feedback check, so leakage is reported as
    # leakage rather than as missing feedback). Provenance comes from the
    # recording/model records themselves.
    adaptation_records: dict[str, Any] = {}
    for rid in sorted({item["recording_id"] for item in feedback}):
        record = repository.get_recording(rid)
        if record is None:
            raise KeyError(f"Adaptation recording {rid!r} not found")
        adaptation_records[rid] = {
            "id": record.id, "subject_id": record.subject_id,
            "chronological_index": record.chronological_index,
        }
    partition_evidence = validate_experiment_partitions(
        baseline_training_config=baseline.training_config,
        evaluation_recording={
            "id": evaluation_recording_record.id,
            "subject_id": evaluation_recording_record.subject_id,
            "chronological_index": evaluation_recording_record.chronological_index,
        },
        adaptation_recordings=adaptation_records,
        feedback=feedback,
        evaluation_kind=evaluation_kind,
    )
    if not feedback:
        raise ValueError("At least one eligible yes/no annotation from an earlier recording of the personalization subject is required; uncertain and unanswered events are excluded")
    if not baseline_record.training_cache_path:
        raise ValueError("Baseline representative training cache is unavailable")
    cache = FeatureDataset.load_npz(baseline_record.training_cache_path)
    baseline_X, baseline_y = _representative_baseline(cache, seed)
    feedback_by_recording: dict[str, list[dict[str, Any]]] = {}
    for item in feedback:
        feedback_by_recording.setdefault(item["recording_id"], []).append(item)
    weak_X: list[np.ndarray] = []
    weak_y: list[int] = []
    weak_weights: list[float] = []
    used_feedback: list[dict[str, Any]] = []
    for recording_id, items in sorted(feedback_by_recording.items()):
        recording = repository.load_recording(recording_id)
        dataset = features_for_recording(recording, baseline)
        for item in items:
            indices = _event_rows(dataset, item["start"], item["end"])
            if not len(indices):
                continue
            weak_X.append(dataset.X[indices])
            weak_y.extend([item["label"]] * len(indices))
            weak_weights.extend([item["weight"]] * len(indices))
            used_feedback.append({**item, "windows": len(indices)})
    if not weak_X or not used_feedback:
        raise ValueError("Eligible annotations did not overlap any usable feature windows")
    X = np.vstack([baseline_X, *weak_X])
    y = np.concatenate([baseline_y, np.asarray(weak_y, dtype=np.int64)])
    weights = np.concatenate([np.ones(len(baseline_y)), np.asarray(weak_weights, dtype=float)])
    algorithm = str(baseline.training_config.get("algorithm", "logistic_regression"))
    pipeline = fit_pipeline(X, y, algorithm, seed, sample_weight=weights)
    existing_ids = {item["id"] for item in repository.models(baseline.family)}
    version = 1
    while f"personalized-{baseline.family}-v{version}" in existing_ids:
        version += 1
    model_id = f"personalized-{baseline.family}-v{version}"
    artifact_path = get_settings().artifact_dir / "models" / f"{model_id}.joblib"
    cache_path = get_settings().artifact_dir / "models" / f"{model_id}_training.npz"
    candidate = ModelBundle(
        pipeline=pipeline, model_id=model_id, family=baseline.family, kind="personalized",
        threshold=baseline.threshold, channel_names=baseline.channel_names, feature_names=baseline.feature_names,
        preprocess_config=baseline.preprocess_config, feature_config=baseline.feature_config,
        training_config={
            **baseline.training_config,
            "parent_model_id": baseline_id,
            "partition_validation": partition_evidence,
            "evaluation_kind": evaluation_kind,
            "adaptation_recording_ids": sorted(feedback_by_recording),
            "evaluation_recording_id": evaluation_recording_id,
            "chronological_rule": "All adaptation recordings have chronological_index strictly lower than evaluation recording",
            "evaluation_feedback_excluded": True,
            "baseline_representative_windows": len(baseline_y),
            "weak_supervision_windows": len(weak_y),
            "eligible_feedback_events": len(used_feedback),
            "weak_labels": used_feedback,
            "patient_weak_label_weight": 0.35,
            "clinician_label_weight": 1.0,
            "uncertain_and_unanswered": "excluded",
            "maximum_windows_per_feedback_event": 30,
            "promotion": "Manual only after BL-005 promotion gate passes on identical untouched evaluation; retraining never auto-promotes",
        },
    )
    candidate.save(artifact_path)
    FeatureDataset(
        X=X, y=y, starts=np.zeros(len(y)), ends=np.zeros(len(y)),
        feature_names=candidate.feature_names, channel_names=candidate.channel_names,
        quality=[{"source": "baseline_or_weak_adaptation"} for _ in range(len(y))],
        subject_ids=["adaptation"] * len(y), recording_ids=["adaptation"] * len(y),
    ).save_npz(cache_path)
    repository.save_model(model_record_values(candidate, artifact_path, cache_path, "candidate", parent_id=baseline_id), preserve_existing_status=False)
    repository.activity("model_training", f"Candidate {model_id} trained; baseline preserved", {"model_id": model_id, "feedback_events": len(used_feedback)})
    evaluation_recording = repository.load_recording(evaluation_recording_id)
    evaluation_dataset = features_for_recording(evaluation_recording, baseline)
    config_values = baseline.training_config.get("evaluation_config", {})
    evaluation_config = EvaluationConfig(**config_values) if config_values else EvaluationConfig()
    partition = f"{evaluation_kind}_{'synthetic' if evaluation_recording.is_synthetic else 'research'}"
    comparisons: dict[str, Any] = {}
    for model in (baseline, candidate):
        metrics, matrix, _ = evaluate_model(model, evaluation_dataset, evaluation_recording.seizures, evaluation_recording.duration, evaluation_config)
        comparisons[model.kind] = repository.record_evaluation({
            "model_version_id": model.model_id, "recording_id": evaluation_recording_id,
            "partition": partition, "metrics": metrics, "confusion_matrix": matrix,
            "evaluation_config": {
                **evaluation_config.as_dict(),
                "event_score_threshold": model.threshold,
                "event_minimum_duration_seconds": model.training_config.get("event_minimum_duration_seconds", 4.0),
                "event_merge_gap_seconds": model.training_config.get("event_merge_gap_seconds", 2.0),
                "reference_annotations": "Synthetic generator annotations (not clinical)" if evaluation_recording.is_synthetic else "Independent CHB-MIT research annotations",
                "adaptation_data_in_evaluation": False,
                "evaluation_kind": evaluation_kind,
                "partition_validation": partition_evidence,
            },
        })
    repository.activity("model_evaluation", f"Baseline and {model_id} evaluated on identical untouched {evaluation_recording_id}", {"evaluation_recording_id": evaluation_recording_id})
    return {"baseline": comparisons["baseline"], "personalized": comparisons["personalized"], "candidate_model_id": model_id, "promoted": False}
