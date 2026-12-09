"""Centralized experiment-partition validation and promotion gate (BL-001/BL-005).

All leakage rules live here so adaptation, the API, and tests share one
implementation. Validation runs *before* any candidate artifact is trained or
written, and its evidence dict is stored immutably in the candidate's training
config and in every evaluation record it produces.
"""
from __future__ import annotations

from typing import Any, Mapping

EVALUATION_KIND_FINAL_CROSS_SUBJECT = "final_held_out_cross_subject"
EVALUATION_KIND_LONGITUDINAL = "longitudinal_within_subject"
EVALUATION_KIND_DEVELOPMENT = "development_validation"

EVALUATION_KINDS = {
    EVALUATION_KIND_FINAL_CROSS_SUBJECT,
    EVALUATION_KIND_LONGITUDINAL,
    EVALUATION_KIND_DEVELOPMENT,
}

ALLOWED_FEEDBACK_SOURCES = {"patient", "clinician", "demonstration_patient", "simulated_annotation"}

# Predeclared research acceptance criteria for manual promotion (BL-005). These
# are fixed constants, not tuned per experiment: a candidate must not degrade
# event sensitivity and must not increase false alarms/hour versus its parent
# baseline on the identical evaluation recording.
RESEARCH_ACCEPTANCE_CRITERIA: dict[str, Any] = {
    "require_partition_validation_evidence": True,
    "allowed_evaluation_kinds": [EVALUATION_KIND_FINAL_CROSS_SUBJECT, EVALUATION_KIND_LONGITUDINAL],
    "same_recording_as_parent": True,
    "event_sensitivity_delta_min": 0.0,
    "false_alarms_per_hour_delta_max": 0.0,
    "require_reference_events": True,
    "note": "Manual promotion only; failing candidates remain inspectable and are never auto-activated.",
}


def _rec_field(rec: Any, key: str) -> Any:
    if isinstance(rec, Mapping):
        return rec.get(key)
    return getattr(rec, key, None)


def validate_experiment_partitions(
    *,
    baseline_training_config: Mapping[str, Any],
    evaluation_recording: Any,
    adaptation_recordings: Mapping[str, Any],
    feedback: list[Mapping[str, Any]],
    evaluation_kind: str = EVALUATION_KIND_FINAL_CROSS_SUBJECT,
) -> dict[str, Any]:
    """Validate an adaptation experiment before any training/artifact writes.

    Rules (all raise ValueError):
    - evaluation recording must not be a baseline training recording;
    - for final cross-subject evaluation the evaluation subject must be
      independent of all baseline training subjects;
    - adaptation and evaluation recordings must be distinct;
    - every adaptation recording must chronologically precede the evaluation
      recording, belong to the evaluation (personalization) subject, and not
      itself be a baseline training recording;
    - every feedback item must have valid provenance and a positive weight;
    - the baseline threshold must have been fixed before evaluation.
    """
    if evaluation_kind not in EVALUATION_KINDS:
        raise ValueError(f"Unknown evaluation_kind {evaluation_kind!r}; expected one of {sorted(EVALUATION_KINDS)}")

    train_recordings = set(baseline_training_config.get("train_recordings") or [])
    train_subjects = set(baseline_training_config.get("train_subjects") or [])
    eval_id = _rec_field(evaluation_recording, "id")
    eval_subject = _rec_field(evaluation_recording, "subject_id")
    eval_index = _rec_field(evaluation_recording, "chronological_index")
    if eval_id is None or eval_subject is None or eval_index is None:
        raise ValueError("Evaluation recording provenance is incomplete (id/subject/chronological_index required)")

    if eval_id in train_recordings:
        raise ValueError(
            f"Evaluation leakage (BL-001): evaluation recording {eval_id!r} is a baseline training "
            f"recording; it cannot be labelled untouched/held-out"
        )
    if evaluation_kind == EVALUATION_KIND_FINAL_CROSS_SUBJECT and eval_subject in train_subjects:
        raise ValueError(
            f"Evaluation leakage (BL-001): cross-subject evaluation subject {eval_subject!r} is among the "
            f"baseline training subjects {sorted(train_subjects)}; use longitudinal_within_subject or "
            f"development_validation explicitly if that is the intended design"
        )
    if not baseline_training_config.get("threshold_fixed_before_evaluation"):
        raise ValueError("Baseline threshold must be fixed before evaluation (threshold_fixed_before_evaluation missing)")

    adaptation_ids = set(adaptation_recordings.keys()) | {str(item.get("recording_id")) for item in feedback}
    if eval_id in adaptation_ids:
        raise ValueError(f"Adaptation and evaluation recordings must be distinct; {eval_id!r} appears in both")
    for item in feedback:
        source = item.get("source")
        if source not in ALLOWED_FEEDBACK_SOURCES:
            raise ValueError(f"Invalid feedback provenance {source!r}; expected one of {sorted(ALLOWED_FEEDBACK_SOURCES)}")
        if item.get("label") not in (0, 1) or not float(item.get("weight") or 0) > 0:
            raise ValueError(f"Ineligible feedback item (label/weight): {dict(item)}")

    for rid in sorted(adaptation_ids):
        record = adaptation_recordings.get(rid)
        if record is None:
            raise ValueError(f"Adaptation recording {rid!r} provenance not found")
        if rid in train_recordings:
            raise ValueError(f"Adaptation recording {rid!r} is a baseline training recording (BL-001/BL-004)")
        r_index = _rec_field(record, "chronological_index")
        r_subject = _rec_field(record, "subject_id")
        if r_index is None or not r_index < eval_index:
            raise ValueError(
                f"Adaptation recording {rid!r} (chronological_index={r_index}) does not strictly precede "
                f"evaluation recording {eval_id!r} (chronological_index={eval_index})"
            )
        if r_subject != eval_subject:
            raise ValueError(
                f"Cross-patient contamination (BL-004): adaptation recording {rid!r} belongs to subject "
                f"{r_subject!r}, not the personalization subject {eval_subject!r}"
            )

    return {
        "validated": True,
        "evaluation_kind": evaluation_kind,
        "baseline_train_recordings": sorted(train_recordings),
        "baseline_train_subjects": sorted(train_subjects),
        "evaluation_recording_id": eval_id,
        "evaluation_subject_id": eval_subject,
        "evaluation_chronological_index": eval_index,
        "adaptation_recording_ids": sorted(adaptation_ids),
        "adaptation_subject_id": eval_subject if adaptation_ids else None,
        "cross_subject": eval_subject not in train_subjects,
        "threshold_fixed_before_evaluation": True,
        "feedback_events": len(feedback),
        "feedback_sources": sorted({str(item.get("source")) for item in feedback}),
    }


def promotion_gate_report(
    *,
    candidate_model_id: str,
    parent_model_id: str | None,
    candidate_training_config: Mapping[str, Any],
    candidate_metrics: Mapping[str, Any] | None,
    parent_metrics: Mapping[str, Any] | None,
    candidate_evaluation_recording_id: str | None,
    parent_evaluation_recording_id: str | None,
) -> dict[str, Any]:
    """Transparent BL-005 gate: compare candidate vs parent on identical data."""
    reasons: list[str] = []
    evidence = candidate_training_config.get("partition_validation") or {}
    if not evidence.get("validated"):
        reasons.append("candidate has no partition_validation evidence (trained before BL-001 validation or validation failed)")
    kind = evidence.get("evaluation_kind")
    if kind not in RESEARCH_ACCEPTANCE_CRITERIA["allowed_evaluation_kinds"]:
        reasons.append(f"evaluation kind {kind!r} is not a promotable final/longitudinal evaluation")
    if candidate_metrics is None:
        reasons.append("candidate has no evaluation on record")
    if parent_metrics is None:
        reasons.append("parent baseline has no evaluation on the same recording to compare against")
    if candidate_evaluation_recording_id is None or candidate_evaluation_recording_id != parent_evaluation_recording_id:
        reasons.append(
            f"parent and candidate were not evaluated on identical data "
            f"(parent: {parent_evaluation_recording_id!r}, candidate: {candidate_evaluation_recording_id!r})"
        )

    def _pick(metrics: Mapping[str, Any] | None, key: str) -> float | None:
        if not metrics:
            return None
        value = metrics.get(key)
        return float(value) if isinstance(value, (int, float)) else None

    cand_sens = _pick(candidate_metrics, "event_sensitivity")
    parent_sens = _pick(parent_metrics, "event_sensitivity")
    cand_fa = _pick(candidate_metrics, "false_alarms_per_hour")
    parent_fa = _pick(parent_metrics, "false_alarms_per_hour")
    sens_delta = (cand_sens - parent_sens) if cand_sens is not None and parent_sens is not None else None
    fa_delta = (cand_fa - parent_fa) if cand_fa is not None and parent_fa is not None else None

    if RESEARCH_ACCEPTANCE_CRITERIA["require_reference_events"]:
        if not candidate_metrics or not candidate_metrics.get("reference_events"):
            reasons.append("evaluation recording contains no reference events; event sensitivity is undefined")
    if sens_delta is not None and sens_delta < RESEARCH_ACCEPTANCE_CRITERIA["event_sensitivity_delta_min"]:
        reasons.append(
            f"event sensitivity degraded {parent_sens} -> {cand_sens} (delta {sens_delta:+.3f}); "
            f"inferior candidates are not promoted"
        )
    if fa_delta is not None and fa_delta > RESEARCH_ACCEPTANCE_CRITERIA["false_alarms_per_hour_delta_max"]:
        reasons.append(f"false alarms/hour increased {parent_fa} -> {cand_fa} (delta {fa_delta:+.3f})")

    return {
        "passed": not reasons,
        "reasons": reasons,
        "criteria": RESEARCH_ACCEPTANCE_CRITERIA,
        "candidate_model_id": candidate_model_id,
        "parent_model_id": parent_model_id,
        "evaluation_recording_id": candidate_evaluation_recording_id,
        "parent": {
            "event_sensitivity": parent_sens,
            "false_alarms_per_hour": parent_fa,
            "window_sensitivity": _pick(parent_metrics, "window_sensitivity"),
            "auprc": _pick(parent_metrics, "auprc"),
        },
        "candidate": {
            "event_sensitivity": cand_sens,
            "false_alarms_per_hour": cand_fa,
            "window_sensitivity": _pick(candidate_metrics, "window_sensitivity"),
            "auprc": _pick(candidate_metrics, "auprc"),
        },
        "event_sensitivity_delta": sens_delta,
        "false_alarms_per_hour_delta": fa_delta,
        "manual_promotion_only": True,
        "rollback": "Re-promote the archived parent baseline at any time; baseline artifacts are retained.",
    }
