"""Classical modeling, event generation and evaluation."""
from .baseline import ModelBundle, concatenate_datasets, train_baseline, fit_pipeline, training_only_subsample
from .events import EventConfig, OnlineEventTracker, event_identity, scores_to_events
from .metrics import EvaluationConfig, evaluate_model, event_metrics, normalize_reference_events
from .validation import (
    EVALUATION_KIND_DEVELOPMENT,
    EVALUATION_KIND_FINAL_CROSS_SUBJECT,
    EVALUATION_KIND_LONGITUDINAL,
    RESEARCH_ACCEPTANCE_CRITERIA,
    promotion_gate_report,
    validate_experiment_partitions,
)

__all__ = [
    "ModelBundle", "concatenate_datasets", "train_baseline", "fit_pipeline", "training_only_subsample",
    "EventConfig", "OnlineEventTracker", "event_identity", "scores_to_events", "EvaluationConfig",
    "evaluate_model", "event_metrics", "normalize_reference_events",
    "EVALUATION_KIND_DEVELOPMENT", "EVALUATION_KIND_FINAL_CROSS_SUBJECT", "EVALUATION_KIND_LONGITUDINAL",
    "RESEARCH_ACCEPTANCE_CRITERIA", "promotion_gate_report", "validate_experiment_partitions",
]
