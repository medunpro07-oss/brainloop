from pathlib import Path

from brainloop.eeg.features import FeatureConfig, extract_recording_features
from brainloop.eeg.synthetic import generate_synthetic_recording
from brainloop.modeling.baseline import ModelBundle, train_baseline
from brainloop.modeling.metrics import EvaluationConfig, evaluate_model


def test_baseline_training_and_untouched_evaluation(tmp_path: Path):
    train_a = generate_synthetic_recording("a", seed=10, profile="train_a")
    train_b = generate_synthetic_recording("b", seed=11, profile="train_b")
    evaluation = generate_synthetic_recording("evaluation", seed=12, profile="evaluation")
    datasets = [extract_recording_features(item, feature_config=FeatureConfig(compute_quality=False)) for item in (train_a, train_b)]
    model, cache = train_baseline(datasets, "test-baseline", "test", tmp_path / "model.joblib", tmp_path / "cache.npz", seed=42)
    assert set(model.training_config["train_subjects"]).isdisjoint({evaluation.subject_id})
    restored = ModelBundle.load(tmp_path / "model.joblib")
    test_dataset = extract_recording_features(evaluation, feature_config=FeatureConfig(compute_quality=False))
    metrics, matrix, events = evaluate_model(restored, test_dataset, evaluation.seizures, evaluation.duration, EvaluationConfig(preictal_tolerance_seconds=2, postictal_tolerance_seconds=5, merge_gap_seconds=5, split_long_events_seconds=60))
    assert matrix[0][0] + matrix[0][1] + matrix[1][0] + matrix[1][1] == len(test_dataset.y)
    assert metrics["window_count"] == len(test_dataset.y)
    assert metrics["auprc"] is not None
    assert metrics["inference_latency_median_ms"] >= 0
    assert isinstance(events, list)
    # BL-008 additions
    assert "strict_event_sensitivity" in metrics and "strict_matching" in metrics
    assert metrics["positive_window_prevalence"] == metrics["positive_windows"] / metrics["window_count"]
    assert "median_emission_latency_seconds" in metrics
    assert "duplicate_predictions" in metrics


def test_attribution_basis_labels_bl007(tmp_path: Path):
    train_a = generate_synthetic_recording("a", seed=10, profile="train_a")
    train_b = generate_synthetic_recording("b", seed=11, profile="train_b")
    datasets = [extract_recording_features(item, feature_config=FeatureConfig(compute_quality=False)) for item in (train_a, train_b)]
    row = datasets[0].X[:1]

    lr, _ = train_baseline(datasets, "lr", "test", tmp_path / "lr.joblib", tmp_path / "lr.npz", seed=42)
    lr_attr = lr.channel_attributions(row)
    assert lr_attr and lr_attr[0]["attribution_basis"] == "local_window_coefficient_contribution"

    rf, _ = train_baseline(datasets, "rf", "test", tmp_path / "rf.joblib", tmp_path / "rf.npz", algorithm="random_forest", seed=42)
    rf_attr = rf.channel_attributions(row)
    assert rf_attr and rf_attr[0]["attribution_basis"] == "global_feature_importance"
    assert "not_this_detection" in rf_attr[0]["explanation_scope"]

    gb, _ = train_baseline(datasets, "gb", "test", tmp_path / "gb.joblib", tmp_path / "gb.npz", algorithm="hist_gradient_boosting", seed=42)
    assert gb.channel_attributions(row) == []  # no native importances claimed
