"""Core recording types. Signal arrays always use microvolts (uV)."""
from __future__ import annotations

from dataclasses import dataclass, field
import json
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray

FloatArray = NDArray[np.float64]


@dataclass(slots=True)
class EEGRecording:
    recording_id: str
    subject_id: str
    data: FloatArray
    sfreq: float
    channel_names: list[str]
    source: str
    is_synthetic: bool
    seizures: list[tuple[float, float]] = field(default_factory=list)
    start_time: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self.data = np.asarray(self.data, dtype=np.float64)
        if self.data.ndim != 2:
            raise ValueError("EEG data must have shape (channels, samples)")
        if self.data.shape[0] != len(self.channel_names) or not self.channel_names:
            raise ValueError("Channel names must match the first data dimension")
        if len(set(self.channel_names)) != len(self.channel_names):
            raise ValueError("Channel names must be unique")
        if not np.isfinite(self.sfreq) or self.sfreq <= 0:
            raise ValueError("Sampling frequency must be positive")
        if self.data.shape[1] < 2:
            raise ValueError("Recording must contain at least two samples")
        if not np.all(np.isfinite(self.data)):
            raise ValueError("Recording contains non-finite samples; inspect the source file")
        for start, end in self.seizures:
            if start < 0 or end <= start or end > self.duration + 1e-6:
                raise ValueError(f"Invalid seizure interval {(start, end)}")
        if self.source == "synthetic" and not self.is_synthetic:
            raise ValueError("Synthetic recordings must be visibly marked is_synthetic=True")

    @property
    def duration(self) -> float:
        return self.data.shape[1] / self.sfreq

    @property
    def n_channels(self) -> int:
        return self.data.shape[0]

    def save_npz(self, path: str | Path) -> Path:
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        metadata = {
            "recording_id": self.recording_id,
            "subject_id": self.subject_id,
            "sfreq": self.sfreq,
            "channel_names": self.channel_names,
            "source": self.source,
            "is_synthetic": self.is_synthetic,
            "seizures": self.seizures,
            "start_time": self.start_time,
            "metadata": self.metadata,
        }
        np.savez_compressed(path, data=self.data, metadata=json.dumps(metadata))
        return path

    @classmethod
    def load_npz(cls, path: str | Path) -> "EEGRecording":
        with np.load(Path(path), allow_pickle=False) as payload:
            metadata = json.loads(str(payload["metadata"].item()))
            metadata["seizures"] = [tuple(map(float, interval)) for interval in metadata["seizures"]]
            return cls(data=payload["data"], **metadata)


@dataclass(slots=True)
class FeatureDataset:
    X: FloatArray
    y: NDArray[np.int64]
    starts: FloatArray
    ends: FloatArray
    feature_names: list[str]
    channel_names: list[str]
    quality: list[dict[str, Any]]
    subject_ids: list[str] = field(default_factory=list)
    recording_ids: list[str] = field(default_factory=list)

    def __post_init__(self) -> None:
        n = self.X.shape[0]
        if self.X.ndim != 2 or self.X.shape[1] != len(self.feature_names):
            raise ValueError("Feature matrix and feature names are inconsistent")
        if not all(len(values) == n for values in (self.y, self.starts, self.ends, self.quality)):
            raise ValueError("Feature rows and labels/timestamps/quality are inconsistent")
        if not np.all(np.isfinite(self.X)):
            raise ValueError("Features contain non-finite values")

    def save_npz(self, path: str | Path) -> Path:
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(
            path,
            X=self.X,
            y=self.y,
            starts=self.starts,
            ends=self.ends,
            feature_names=np.asarray(self.feature_names),
            channel_names=np.asarray(self.channel_names),
            quality=np.asarray([json.dumps(item) for item in self.quality]),
            subject_ids=np.asarray(self.subject_ids or [""] * len(self.y)),
            recording_ids=np.asarray(self.recording_ids or [""] * len(self.y)),
        )
        return path

    @classmethod
    def load_npz(cls, path: str | Path) -> "FeatureDataset":
        with np.load(Path(path), allow_pickle=False) as p:
            return cls(
                X=p["X"], y=p["y"], starts=p["starts"], ends=p["ends"],
                feature_names=p["feature_names"].tolist(),
                channel_names=p["channel_names"].tolist(),
                quality=[json.loads(item) for item in p["quality"].tolist()],
                subject_ids=p["subject_ids"].tolist(), recording_ids=p["recording_ids"].tolist(),
            )
