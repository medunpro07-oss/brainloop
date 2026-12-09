"""Deterministic synthetic EEG for software tests, never clinical validation."""
from __future__ import annotations

from typing import Iterable

import numpy as np
from scipy import signal

from .types import EEGRecording

SYNTHETIC_CHANNELS = ["FP1-F7", "F7-T7", "T7-P7", "P7-O1", "FP2-F4", "F4-C4", "C4-P4", "P4-O2"]

PROFILES: dict[str, dict[str, object]] = {
    "train_a": {"duration": 160.0, "events": [(32.0, 45.0), (108.0, 122.0)], "artifacts": [(68.0, 74.0, "motion")], "subject": "synthetic-subject-a"},
    "train_b": {"duration": 170.0, "events": [(26.0, 39.0), (91.0, 106.0), (139.0, 150.0)], "artifacts": [(56.0, 63.0, "rhythmic_mimic"), (120.0, 124.0, "eye")], "subject": "synthetic-subject-b"},
    "adaptation": {"duration": 180.0, "events": [(30.0, 43.0), (88.0, 102.0), (145.0, 158.0)], "artifacts": [(58.0, 67.0, "rhythmic_mimic"), (119.0, 124.0, "motion")], "subject": "synthetic-demo-patient"},
    "evaluation": {"duration": 180.0, "events": [(42.0, 56.0), (119.0, 134.0)], "artifacts": [(76.0, 83.0, "rhythmic_mimic"), (151.0, 156.0, "motion")], "subject": "synthetic-demo-patient"},
}


def generate_synthetic_recording(
    recording_id: str = "synthetic_demo_adaptation",
    subject_id: str = "synthetic-demo-patient",
    duration: float = 180.0,
    sfreq: float = 128.0,
    seed: int = 20261205,
    events: Iterable[tuple[float, float]] | None = None,
    profile: str | None = None,
) -> EEGRecording:
    """Generate background EEG plus explicit evolving ictal-like synthetic patterns.

    The generated intervals are annotations supplied by this generator, not patient
    observations or clinical ground truth. Detection still requires model inference.
    """
    if profile:
        if profile not in PROFILES:
            raise ValueError(f"Unknown synthetic profile {profile!r}")
        selected = PROFILES[profile]
        duration = float(selected["duration"])
        events = selected["events"]  # type: ignore[assignment]
        subject_id = str(selected["subject"])
    events = list(events or [])
    if duration < 10 or sfreq < 64:
        raise ValueError("Synthetic demo requires duration >= 10 s and sfreq >= 64 Hz")
    n_samples = int(round(duration * sfreq))
    times = np.arange(n_samples, dtype=np.float64) / sfreq
    rng = np.random.default_rng(seed)
    data = np.zeros((len(SYNTHETIC_CHANNELS), n_samples), dtype=np.float64)
    artifacts: list[dict[str, object]] = []
    if profile:
        artifacts = [dict(start=start, end=end, kind=kind) for start, end, kind in PROFILES[profile]["artifacts"]]  # type: ignore[index]
    for channel_index in range(len(SYNTHETIC_CHANNELS)):
        alpha_frequency = rng.uniform(8.0, 11.5)
        phase = rng.uniform(0, 2 * np.pi)
        alpha = np.sin(2 * np.pi * alpha_frequency * times + phase)
        theta = np.sin(2 * np.pi * rng.uniform(4.0, 6.5) * times + rng.uniform(0, 2 * np.pi))
        drift = np.sin(2 * np.pi * rng.uniform(0.15, 0.35) * times + phase / 2)
        white = rng.normal(0, 1, n_samples)
        sos = signal.butter(2, [0.5, min(40.0, sfreq / 2 - 1)], btype="bandpass", fs=sfreq, output="sos")
        colored = signal.sosfilt(sos, white)
        data[channel_index] = (
            rng.uniform(5, 9) * alpha + rng.uniform(2, 4) * theta
            + rng.uniform(1, 3) * drift + rng.uniform(3.5, 6.5) * colored
        )
    # Eye and motion events are non-seizure signal-quality challenges.
    for artifact in artifacts:
        start, end, kind = float(artifact["start"]), float(artifact["end"]), str(artifact["kind"])
        mask = (times >= start) & (times < end)
        local = times[mask] - start
        envelope = np.sin(np.pi * np.clip(local / (end - start), 0, 1)) ** 2
        if kind == "motion":
            for channel in range(len(SYNTHETIC_CHANNELS)):
                burst = rng.normal(0, 1, len(local))
                data[channel, mask] += envelope * (180 * burst + 80 * np.sin(2 * np.pi * 18 * local + channel))
        elif kind == "rhythmic_mimic":
            for channel in range(len(SYNTHETIC_CHANNELS)):
                # Spatially narrow rhythmic activity with no ictal frequency evolution.
                gain = 42 if channel in (0, 4) else 15
                data[channel, mask] += envelope * gain * np.sin(2 * np.pi * 8.5 * local + channel * 0.15)
        else:
            blink = np.exp(-((local - (end - start) / 2) / max((end - start) / 6, 0.1)) ** 2)
            data[0, mask] += 130 * blink
            data[4, mask] += 110 * blink
    for event_index, (start, end) in enumerate(events):
        if start < 0 or end <= start or end > duration:
            raise ValueError(f"Invalid synthetic event {(start, end)}")
        mask = (times >= start) & (times < end)
        local = times[mask] - start
        event_duration = end - start
        envelope = np.sin(np.pi * np.clip(local / event_duration, 0, 1)) ** 0.6
        onset = np.clip(local / 3.0, 0, 1)
        offset = np.clip((event_duration - local) / 3.0, 0, 1)
        envelope *= np.minimum(onset, offset)
        # Evolving rhythmic discharge: instantaneous frequency falls from ~7 to ~3 Hz.
        chirp = (3.0 - 7.0) / max(event_duration, 1)
        base_phase = 2 * np.pi * (7.0 * local + 0.5 * chirp * local**2)
        spatial_gain = rng.uniform(0.75, 1.25, len(SYNTHETIC_CHANNELS))
        delay = np.linspace(0, 0.6, len(SYNTHETIC_CHANNELS))
        for channel in range(len(SYNTHETIC_CHANNELS)):
            delayed_phase = 2 * np.pi * (7.0 * np.maximum(local - delay[channel], 0) + 0.5 * chirp * np.maximum(local - delay[channel], 0) ** 2)
            harmonic = 0.25 * np.sin(2 * delayed_phase + channel * 0.2)
            spike = np.tanh(2.2 * np.sin(delayed_phase + channel * 0.12))
            data[channel, mask] += envelope * spatial_gain[channel] * (75 * spike + 20 * np.sin(base_phase + channel * 0.1) + 15 * harmonic)
    metadata = {
        "generator": "BrainLoop deterministic synthetic EEG v1",
        "seed": seed,
        "profile": profile,
        "non_seizure_artifacts": artifacts,
        "clinical_data": False,
        "warning": "Synthetic software-demonstration data; not physiological or clinical evidence.",
    }
    return EEGRecording(
        recording_id=recording_id, subject_id=subject_id, data=data, sfreq=sfreq,
        channel_names=SYNTHETIC_CHANNELS.copy(), source="synthetic", is_synthetic=True,
        seizures=events, metadata=metadata,
    )


def synthetic_demo_recordings(seed: int = 20261205) -> dict[str, EEGRecording]:
    return {
        "synthetic_train_a": generate_synthetic_recording("synthetic_train_a", seed=seed + 1, profile="train_a"),
        "synthetic_train_b": generate_synthetic_recording("synthetic_train_b", seed=seed + 2, profile="train_b"),
        "synthetic_demo_adaptation": generate_synthetic_recording("synthetic_demo_adaptation", seed=seed + 3, profile="adaptation"),
        "synthetic_demo_evaluation": generate_synthetic_recording("synthetic_demo_evaluation", seed=seed + 4, profile="evaluation"),
    }
