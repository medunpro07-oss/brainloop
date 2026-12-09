"""Window- and event-level evaluation with explicit, reproducible definitions."""
from __future__ import annotations

from dataclasses import asdict, dataclass
import time
from typing import Any

import numpy as np
from sklearn.metrics import average_precision_score, confusion_matrix

from .baseline import ModelBundle
from .events import EventConfig, scores_to_events
from ..eeg.types import FeatureDataset


@dataclass(frozen=True, slots=True)
class EvaluationConfig:
    preictal_tolerance_seconds: float = 30.0
    postictal_tolerance_seconds: float = 60.0
    merge_gap_seconds: float = 90.0
    split_long_events_seconds: float = 300.0

    def as_dict(self) -> dict[str, float]:
        return asdict(self)


def _overlap(first: tuple[float, float], second: tuple[float, float]) -> bool:
    return first[0] < second[1] and second[0] < first[1]


def normalize_reference_events(events: list[tuple[float, float]], config: EvaluationConfig) -> list[tuple[float, float]]:
    """SzCORE-inspired merge/split normalization; tolerances are applied only when matching."""
    if not events:
        return []
    merged: list[list[float]] = []
    for start, end in sorted(events):
        if merged and start - merged[-1][1] < config.merge_gap_seconds:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    normalized: list[tuple[float, float]] = []
    for start, end in merged:
        cursor = start
        while end - cursor > config.split_long_events_seconds:
            normalized.append((cursor, cursor + config.split_long_events_seconds))
            cursor += config.split_long_events_seconds
        normalized.append((cursor, end))
    return normalized


def event_metrics(
    predicted: list[dict[str, Any]],
    reference: list[tuple[float, float]],
    duration_seconds: float,
    config: EvaluationConfig,
) -> dict[str, Any]:
    references = normalize_reference_events(reference, config)
    predictions = [(float(item["start_time"]), float(item["end_time"])) for item in predicted]
    expanded = [(max(0.0, start - config.preictal_tolerance_seconds), end + config.postictal_tolerance_seconds) for start, end in references]
    matched_predictions = {index for index, prediction in enumerate(predictions) if any(_overlap(prediction, reference) for reference in expanded)}
    matched_references = {index for index, reference in enumerate(expanded) if any(_overlap(prediction, reference) for prediction in predictions)}
    tp = len(matched_predictions)
    fp = len(predictions) - tp
    fn = len(references) - len(matched_references)
    precision = tp / (tp + fp) if tp + fp else None
    sensitivity = len(matched_references) / len(references) if references else None
    f1 = 2 * precision * sensitivity / (precision + sensitivity) if precision is not None and sensitivity is not None and precision + sensitivity > 0 else (0.0 if precision is not None and sensitivity is not None else None)
    hours = duration_seconds / 3600
    latencies: list[float] = []
    for ref_index in matched_references:
        matches = [predictions[pred_index] for pred_index in matched_predictions if _overlap(predictions[pred_index], expanded[ref_index])]
        if matches:
            latencies.append(min(match[0] for match in matches) - references[ref_index][0])
    return {
        "reference_events": len(references), "predicted_events": len(predictions),
        "event_tp_predictions": tp, "event_fp_predictions": fp, "event_fn_references": fn,
        "event_precision": precision, "event_sensitivity": sensitivity, "event_f1": f1,
        "false_alarms_per_hour": fp / hours if hours > 0 else None,
        "false_alarms_per_24_hours": 24 * fp / hours if hours > 0 else None,
        "median_onset_latency_seconds": float(np.median(latencies)) if latencies else None,
        "evaluated_hours": hours,
        "matching": "Any temporal overlap after expanding references by configured pre/post tolerances; event precision counts matched predicted events and sensitivity counts matched references.",
    }


def evaluate_model(
    model: ModelBundle,
    dataset: FeatureDataset,
    reference_seizures: list[tuple[float, float]],
    recording_duration: float,
    evaluation_config: EvaluationConfig | None = None,
) -> tuple[dict[str, Any], list[list[int]], list[dict[str, Any]]]:
    evaluation_config = evaluation_config or EvaluationConfig()
    if dataset.feature_names != model.feature_names:
        raise ValueError("Evaluation feature layout differs from the model")
    scores = np.empty(len(dataset.y), dtype=float)
    latencies = np.empty(len(dataset.y), dtype=float)
    # Deliberately measure one-window inference, not divide a batch timer by batch size.
    for index, row in enumerate(dataset.X):
        started = time.perf_counter()
        scores[index] = model.score_features(row.reshape(1, -1))[0]
        latencies[index] = (time.perf_counter() - started) * 1000
    predictions = (scores >= model.threshold).astype(int)
    matrix = confusion_matrix(dataset.y, predictions, labels=[0, 1])
    tn, fp, fn, tp = (int(value) for value in matrix.ravel())
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else None
    specificity = tn / (tn + fp) if tn + fp else None
    f1 = 2 * precision * recall / (precision + recall) if recall is not None and precision + recall > 0 else (0.0 if recall is not None else None)
    auprc = float(average_precision_score(dataset.y, scores)) if len(np.unique(dataset.y)) == 2 else None
    event_config = EventConfig(
        threshold=model.threshold,
        minimum_duration_seconds=float(model.training_config.get("event_minimum_duration_seconds", 4.0)),
        merge_gap_seconds=float(model.training_config.get("event_merge_gap_seconds", 2.0)),
    )
    events = scores_to_events(dataset.starts, dataset.ends, scores, event_config)
    metrics = {
        "window_count": len(dataset.y), "positive_windows": int(dataset.y.sum()),
        "window_precision": precision, "window_recall": recall, "window_sensitivity": recall,
        "window_specificity": specificity, "window_f1": f1, "auprc": auprc,
        "inference_latency_median_ms": float(np.median(latencies)),
        "inference_latency_p95_ms": float(np.percentile(latencies, 95)),
        "score_note": "Model scores are uncalibrated; metrics describe this exact evaluation partition only.",
        **event_metrics(events, reference_seizures, recording_duration, evaluation_config),
    }
    return metrics, matrix.tolist(), events
