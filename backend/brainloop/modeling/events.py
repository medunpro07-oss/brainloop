"""Deterministic score-to-event conversion and online deduplication."""
from __future__ import annotations

from dataclasses import dataclass, field
import hashlib
from typing import Any

import numpy as np


@dataclass(frozen=True, slots=True)
class EventConfig:
    threshold: float = 0.55
    minimum_duration_seconds: float = 4.0
    merge_gap_seconds: float = 2.0

    def as_dict(self) -> dict[str, float]:
        return {
            "threshold": self.threshold, "minimum_duration_seconds": self.minimum_duration_seconds,
            "merge_gap_seconds": self.merge_gap_seconds,
        }


def scores_to_events(
    starts: np.ndarray,
    ends: np.ndarray,
    scores: np.ndarray,
    config: EventConfig,
) -> list[dict[str, Any]]:
    """Bridge short gaps first, then apply the minimum event-duration rule."""
    starts = np.asarray(starts, dtype=float)
    ends = np.asarray(ends, dtype=float)
    scores = np.asarray(scores, dtype=float)
    if not (len(starts) == len(ends) == len(scores)):
        raise ValueError("Event score timelines must have equal lengths")
    runs: list[list[int]] = []
    current: list[int] = []
    for index, score in enumerate(scores):
        if score >= config.threshold:
            current.append(index)
        elif current:
            runs.append(current)
            current = []
    if current:
        runs.append(current)
    intervals: list[dict[str, Any]] = []
    for run in runs:
        start, end = float(starts[run[0]]), float(ends[run[-1]])
        trace = scores[run]
        interval = {
            "start_time": start, "end_time": end, "detection_time": float(ends[run[0]]),
            "original_model_score": float(trace[0]), "peak_model_score": float(trace.max()),
            "mean_model_score": float(trace.mean()), "score_trace": [round(float(value), 6) for value in trace],
            "last_window_end": end,
        }
        if intervals and start - float(intervals[-1]["end_time"]) <= config.merge_gap_seconds:
            previous = intervals[-1]
            combined_trace = previous["score_trace"] + interval["score_trace"]
            previous["end_time"] = end
            previous["last_window_end"] = end
            previous["peak_model_score"] = max(previous["peak_model_score"], interval["peak_model_score"])
            previous["mean_model_score"] = float(np.mean(combined_trace))
            previous["score_trace"] = combined_trace
        else:
            intervals.append(interval)
    return [item for item in intervals if item["end_time"] - item["start_time"] >= config.minimum_duration_seconds]


def event_identity(recording_id: str, model_id: str, start: float, end: float) -> str:
    value = f"{recording_id}|{model_id}|{start:.3f}|{end:.3f}"
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


@dataclass
class OnlineEventTracker:
    config: EventConfig
    recording_id: str
    model_id: str
    starts: list[float] = field(default_factory=list)
    ends: list[float] = field(default_factory=list)
    scores: list[float] = field(default_factory=list)
    emitted: set[str] = field(default_factory=set)

    def update(self, start: float, end: float, score: float, flush: bool = False) -> list[dict[str, Any]]:
        self.starts.append(float(start))
        self.ends.append(float(end))
        self.scores.append(float(score))
        finalized: list[dict[str, Any]] = []
        intervals = scores_to_events(np.asarray(self.starts), np.asarray(self.ends), np.asarray(self.scores), self.config)
        for interval in intervals:
            # Keep the latest run open until no later run can be merged into it.
            is_pending = self.ends[-1] - interval["end_time"] <= self.config.merge_gap_seconds
            if is_pending and not flush:
                continue
            key = event_identity(self.recording_id, self.model_id, interval["start_time"], interval["end_time"])
            if key in self.emitted:
                continue
            self.emitted.add(key)
            interval["event_key"] = key
            finalized.append(interval)
        return finalized

    def flush(self) -> list[dict[str, Any]]:
        if not self.starts:
            return []
        finalized: list[dict[str, Any]] = []
        intervals = scores_to_events(np.asarray(self.starts), np.asarray(self.ends), np.asarray(self.scores), self.config)
        for interval in intervals:
            key = event_identity(self.recording_id, self.model_id, interval["start_time"], interval["end_time"])
            if key in self.emitted:
                continue
            self.emitted.add(key)
            interval["event_key"] = key
            finalized.append(interval)
        return finalized

    def reset(self) -> None:
        self.starts.clear()
        self.ends.clear()
        self.scores.clear()
        self.emitted.clear()
