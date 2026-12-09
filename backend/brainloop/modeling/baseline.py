"""Versioned classical model training and inference."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import time
from typing import Any, Iterable

import joblib
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from ..eeg.features import FeatureConfig, extract_window_features
from ..eeg.preprocessing import PreprocessConfig
from ..eeg.types import FeatureDataset, FloatArray


@dataclass
class ModelBundle:
    pipeline: Pipeline
    model_id: str
    family: str
    kind: str
    threshold: float
    channel_names: list[str]
    feature_names: list[str]
    preprocess_config: PreprocessConfig
    feature_config: FeatureConfig
    training_config: dict[str, Any]

    def save(self, path: str | Path) -> Path:
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump({
            "format_version": 1,
            "pipeline": self.pipeline,
            "model_id": self.model_id,
            "family": self.family,
            "kind": self.kind,
            "threshold": self.threshold,
            "channel_names": self.channel_names,
            "feature_names": self.feature_names,
            "preprocess_config": self.preprocess_config.as_dict(),
            "feature_config": self.feature_config.as_dict(),
            "training_config": self.training_config,
        }, path)
        return path

    @classmethod
    def load(cls, path: str | Path) -> "ModelBundle":
        payload = joblib.load(Path(path))
        if payload.get("format_version") != 1:
            raise ValueError("Unsupported model artifact format")
        return cls(
            pipeline=payload["pipeline"], model_id=payload["model_id"], family=payload["family"],
            kind=payload["kind"], threshold=float(payload["threshold"]),
            channel_names=payload["channel_names"], feature_names=payload["feature_names"],
            preprocess_config=PreprocessConfig(**payload["preprocess_config"]),
            feature_config=FeatureConfig(**payload["feature_config"]),
            training_config=payload["training_config"],
        )

    def score_features(self, X: FloatArray) -> FloatArray:
        if X.ndim != 2 or X.shape[1] != len(self.feature_names):
            raise ValueError("Inference feature layout does not match the model")
        scores = self.pipeline.predict_proba(X)[:, 1]
        return np.clip(scores, 0.0, 1.0)

    def score_preprocessed_window(self, window: FloatArray, sfreq: float) -> tuple[float, float, list[dict[str, Any]]]:
        if window.shape[0] != len(self.channel_names):
            raise ValueError("Inference channel layout does not match the model")
        started = time.perf_counter()
        features = extract_window_features(window, sfreq, self.channel_names).reshape(1, -1)
        score = float(self.score_features(features)[0])
        latency_ms = (time.perf_counter() - started) * 1000
        return score, latency_ms, self.channel_attributions(features)

    def channel_attributions(self, features: FloatArray) -> list[dict[str, Any]]:
        """Channel attribution with an explicit basis label (BL-007).

        Logistic regression: a *local* single-window contribution
        (|scaled feature × coefficient| summed per channel). Random forest:
        *global* feature importances summed per channel — these describe the
        model overall and must not be read as explaining this detection.
        Gradient boosting exposes no native importances here, so no attribution
        is reported. In no case is attribution clinical seizure localization.
        """
        classifier = self.pipeline.named_steps["classifier"]
        scaler = self.pipeline.named_steps["scaler"]
        if hasattr(classifier, "coef_"):
            scaled = scaler.transform(features)
            importance = np.abs(scaled[0] * classifier.coef_[0])
            basis = "local_window_coefficient_contribution"
            scope = "single_window_model_contribution_not_clinical_localization"
        elif hasattr(classifier, "feature_importances_"):
            importance = np.asarray(classifier.feature_importances_)
            basis = "global_feature_importance"
            scope = "global_model_importance_not_this_detection"
        else:
            return []
        per_channel = importance.reshape(len(self.channel_names), -1).sum(axis=1)
        total = float(per_channel.sum())
        order = np.argsort(per_channel)[::-1][:5]
        return [
            {
                "channel": self.channel_names[index],
                "relative_attribution": float(per_channel[index] / total) if total > 0 else None,
                "attribution_basis": basis,
                "explanation_scope": scope,
            }
            for index in order
        ]


def concatenate_datasets(datasets: Iterable[FeatureDataset]) -> FeatureDataset:
    datasets = list(datasets)
    if not datasets:
        raise ValueError("At least one feature dataset is required")
    names = datasets[0].feature_names
    channels = datasets[0].channel_names
    if any(item.feature_names != names or item.channel_names != channels for item in datasets):
        raise ValueError("Training recordings must share an explicit channel/feature layout")
    return FeatureDataset(
        X=np.vstack([item.X for item in datasets]),
        y=np.concatenate([item.y for item in datasets]),
        starts=np.concatenate([item.starts for item in datasets]),
        ends=np.concatenate([item.ends for item in datasets]),
        feature_names=names, channel_names=channels,
        quality=sum((item.quality for item in datasets), []),
        subject_ids=sum((item.subject_ids for item in datasets), []),
        recording_ids=sum((item.recording_ids for item in datasets), []),
    )


def training_only_subsample(dataset: FeatureDataset, negative_positive_ratio: float, seed: int) -> FeatureDataset:
    """Retain every positive and sample varied training negatives; never subsample test data."""
    positive = np.flatnonzero(dataset.y == 1)
    negative = np.flatnonzero(dataset.y == 0)
    if len(positive) == 0 or len(negative) == 0:
        raise ValueError("Baseline training requires both seizure and non-seizure windows")
    maximum_negative = min(len(negative), max(len(positive), int(round(len(positive) * negative_positive_ratio))))
    rng = np.random.default_rng(seed)
    # Even coverage across recordings is preferable to sampling only adjacent easy negatives.
    selected_negative: list[int] = []
    recording_ids = np.asarray(dataset.recording_ids)
    for recording_id in sorted(set(recording_ids[negative])):
        candidates = negative[recording_ids[negative] == recording_id]
        quota = max(1, round(maximum_negative * len(candidates) / len(negative)))
        selected_negative.extend(rng.choice(candidates, size=min(quota, len(candidates)), replace=False).tolist())
    if len(selected_negative) > maximum_negative:
        selected_negative = rng.choice(selected_negative, size=maximum_negative, replace=False).tolist()
    indices = np.sort(np.concatenate([positive, np.asarray(selected_negative, dtype=int)]))
    return FeatureDataset(
        X=dataset.X[indices], y=dataset.y[indices], starts=dataset.starts[indices], ends=dataset.ends[indices],
        feature_names=dataset.feature_names, channel_names=dataset.channel_names,
        quality=[dataset.quality[index] for index in indices],
        subject_ids=[dataset.subject_ids[index] for index in indices],
        recording_ids=[dataset.recording_ids[index] for index in indices],
    )


def fit_pipeline(X: FloatArray, y: np.ndarray, algorithm: str, seed: int, sample_weight: FloatArray | None = None) -> Pipeline:
    if algorithm == "logistic_regression":
        classifier = LogisticRegression(class_weight="balanced", max_iter=1500, random_state=seed, solver="lbfgs")
    elif algorithm == "random_forest":
        classifier = RandomForestClassifier(n_estimators=250, max_depth=12, min_samples_leaf=2, class_weight="balanced_subsample", random_state=seed, n_jobs=-1)
    elif algorithm == "hist_gradient_boosting":
        classifier = HistGradientBoostingClassifier(
            max_iter=250, learning_rate=0.06, max_leaf_nodes=31,
            class_weight="balanced", random_state=seed,
        )
    else:
        raise ValueError("Supported algorithms are logistic_regression, random_forest, hist_gradient_boosting")
    pipeline = Pipeline([("scaler", StandardScaler()), ("classifier", classifier)])
    pipeline.fit(X, y, classifier__sample_weight=sample_weight)
    return pipeline


def train_baseline(
    datasets: list[FeatureDataset],
    model_id: str,
    family: str,
    artifact_path: str | Path,
    cache_path: str | Path,
    algorithm: str = "logistic_regression",
    threshold: float = 0.55,
    negative_positive_ratio: float = 8.0,
    seed: int = 20261205,
    extra_config: dict[str, Any] | None = None,
) -> tuple[ModelBundle, FeatureDataset]:
    combined = concatenate_datasets(datasets)
    sampled = training_only_subsample(combined, negative_positive_ratio, seed)
    pipeline = fit_pipeline(sampled.X, sampled.y, algorithm, seed)
    train_subjects = sorted(set(combined.subject_ids))
    train_recordings = sorted(set(combined.recording_ids))
    bundle = ModelBundle(
        pipeline=pipeline, model_id=model_id, family=family, kind="baseline", threshold=threshold,
        channel_names=combined.channel_names, feature_names=combined.feature_names,
        preprocess_config=PreprocessConfig(), feature_config=FeatureConfig(),
        training_config={
            "algorithm": algorithm, "random_seed": seed, "threshold_fixed_before_evaluation": threshold,
            "negative_positive_ratio_training_only": negative_positive_ratio,
            "train_subjects": train_subjects, "train_recordings": train_recordings,
            "sampled_windows": len(sampled.y), "positive_windows": int(sampled.y.sum()),
            "negative_windows": int((1 - sampled.y).sum()),
            "normalization": "StandardScaler fitted on sampled training rows only",
            "score_interpretation": "Uncalibrated classifier score, not a medically reliable probability",
            **(extra_config or {}),
        },
    )
    bundle.save(artifact_path)
    sampled.save_npz(cache_path)
    return bundle, sampled
