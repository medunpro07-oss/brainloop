"""Sliding-window EEG features for an interpretable classical baseline."""
from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Iterator

import numpy as np
from scipy import signal

from .preprocessing import PreprocessConfig, preprocess, signal_quality
from .types import EEGRecording, FeatureDataset, FloatArray

BANDS: tuple[tuple[str, float, float], ...] = (
    ("delta", 0.5, 4.0),
    ("theta", 4.0, 8.0),
    ("alpha", 8.0, 13.0),
    ("beta", 13.0, 30.0),
    ("gamma", 30.0, 45.0),
)
LOCAL_FEATURES = (
    "rms_uv", "line_length_uv", "variance_uv2", "peak_to_peak_uv",
    "spectral_entropy", "zero_crossing_rate_hz", "hjorth_mobility", "hjorth_complexity",
    *(f"log_power_{band}_{low:g}_{high:g}hz" for band, low, high in BANDS),
    *(f"relative_power_{band}_{low:g}_{high:g}hz" for band, low, high in BANDS),
)


@dataclass(frozen=True, slots=True)
class FeatureConfig:
    window_seconds: float = 2.0
    stride_seconds: float = 1.0
    positive_overlap: float = 0.5
    compute_quality: bool = True

    def validate(self) -> None:
        if self.window_seconds <= 0 or self.stride_seconds <= 0:
            raise ValueError("Window and stride durations must be positive")
        if not 0 < self.positive_overlap <= 1:
            raise ValueError("Positive overlap must be in (0, 1]")

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def seizure_overlap(start: float, end: float, seizures: list[tuple[float, float]]) -> float:
    duration = end - start
    if duration <= 0:
        return 0.0
    overlap = sum(max(0.0, min(end, seizure_end) - max(start, seizure_start)) for seizure_start, seizure_end in seizures)
    return min(1.0, overlap / duration)


def window_bounds(n_samples: int, sfreq: float, config: FeatureConfig) -> Iterator[tuple[int, int, float, float]]:
    config.validate()
    size = int(round(config.window_seconds * sfreq))
    step = int(round(config.stride_seconds * sfreq))
    if size < 4 or size > n_samples:
        return
    for first in range(0, n_samples - size + 1, step):
        last = first + size
        yield first, last, first / sfreq, last / sfreq


def _safe_name(channel: str) -> str:
    return "".join(character.lower() if character.isalnum() else "_" for character in channel).strip("_")


def feature_names(channel_names: list[str]) -> list[str]:
    return [f"{_safe_name(channel)}__{feature}" for channel in channel_names for feature in LOCAL_FEATURES]


def extract_window_features(window: FloatArray, sfreq: float, channel_names: list[str]) -> FloatArray:
    """Extract fixed-order physical-unit and spectral features from one window.

    Per-window detrending removes offset while preserving amplitude features. The
    classifier's StandardScaler, fitted only on training patients, normalizes columns.
    """
    window = np.asarray(window, dtype=np.float64)
    if window.ndim != 2 or window.shape[0] != len(channel_names) or window.shape[1] < 4:
        raise ValueError("Window shape must be channels by at least four samples")
    if not np.all(np.isfinite(window)):
        raise ValueError("Cannot extract features from non-finite EEG")
    centered = signal.detrend(window, axis=-1, type="linear")
    nperseg = min(256, window.shape[1])
    freqs, psd = signal.welch(centered, fs=sfreq, axis=-1, nperseg=nperseg, detrend=False)
    resolution = float(freqs[1] - freqs[0]) if len(freqs) > 1 else 1.0
    total_mask = (freqs >= BANDS[0][1]) & (freqs <= min(BANDS[-1][2], sfreq / 2))
    total_power = np.trapezoid(psd[:, total_mask], freqs[total_mask], axis=-1) if np.any(total_mask) else np.zeros(window.shape[0])
    rows: list[np.ndarray] = []
    for index, samples in enumerate(centered):
        variance = float(np.var(samples))
        rms = float(np.sqrt(np.mean(samples**2)))
        line_length = float(np.sum(np.abs(np.diff(samples))))
        ptp = float(np.ptp(samples))
        normalized_psd = psd[index, total_mask]
        probability = normalized_psd / max(float(np.sum(normalized_psd)), 1e-20)
        entropy = float(-np.sum(probability * np.log(probability + 1e-20)) / max(np.log(len(probability)), 1e-20)) if len(probability) > 1 else 0.0
        zero_crossing = float(np.count_nonzero(np.signbit(samples[:-1]) != np.signbit(samples[1:])) * sfreq / max(2 * (len(samples) - 1), 1))
        first_difference = np.diff(samples)
        second_difference = np.diff(first_difference)
        mobility = float(np.sqrt(max(np.var(first_difference), 0.0) / max(variance, 1e-20)))
        difference_mobility = float(np.sqrt(max(np.var(second_difference), 0.0) / max(np.var(first_difference), 1e-20)))
        complexity = difference_mobility / max(mobility, 1e-12)
        absolute: list[float] = []
        relative: list[float] = []
        for _, low, high in BANDS:
            mask = (freqs >= low) & (freqs < min(high, sfreq / 2))
            power = float(np.trapezoid(psd[index, mask], freqs[mask])) if np.count_nonzero(mask) > 1 else float(np.sum(psd[index, mask]) * resolution)
            absolute.append(float(np.log10(power + 1e-12)))
            relative.append(power / max(float(total_power[index]), 1e-12))
        rows.append(np.asarray([
            rms, line_length, variance, ptp, entropy, zero_crossing, mobility, complexity,
            *absolute, *relative,
        ], dtype=np.float64))
    result = np.concatenate(rows)
    if not np.all(np.isfinite(result)):
        raise ValueError("Non-finite EEG features produced")
    return result


def extract_recording_features(
    recording: EEGRecording,
    preprocess_config: PreprocessConfig | None = None,
    feature_config: FeatureConfig | None = None,
    already_preprocessed: bool = False,
) -> FeatureDataset:
    preprocess_config = preprocess_config or PreprocessConfig()
    feature_config = feature_config or FeatureConfig()
    feature_config.validate()
    if already_preprocessed:
        data = recording.data
        notices: list[str] = []
    else:
        data, notices = preprocess(recording.data, recording.sfreq, preprocess_config)
    expected_names = feature_names(recording.channel_names)
    features: list[FloatArray] = []
    labels: list[int] = []
    starts: list[float] = []
    ends: list[float] = []
    quality: list[dict[str, Any]] = []
    for first, last, start, end in window_bounds(data.shape[1], recording.sfreq, feature_config):
        window = data[:, first:last]
        features.append(extract_window_features(window, recording.sfreq, recording.channel_names))
        overlap = seizure_overlap(start, end, recording.seizures)
        labels.append(int(overlap >= feature_config.positive_overlap))
        starts.append(start)
        ends.append(end)
        if feature_config.compute_quality:
            item = signal_quality(window, recording.sfreq, preprocess_config)
            item["seizure_overlap_fraction"] = overlap
            quality.append(item)
        else:
            quality.append({"status": "not_computed", "flagged_channels": [], "channels": []})
    if not features:
        raise ValueError(f"Recording {recording.recording_id!r} is too short for the configured window")
    result = FeatureDataset(
        X=np.vstack(features), y=np.asarray(labels, dtype=np.int64),
        starts=np.asarray(starts), ends=np.asarray(ends),
        feature_names=expected_names, channel_names=recording.channel_names,
        quality=quality, subject_ids=[recording.subject_id] * len(labels),
        recording_ids=[recording.recording_id] * len(labels),
    )
    if notices:
        result.quality[0]["preprocessing_notices"] = notices
    return result
