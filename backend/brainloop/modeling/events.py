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
    """Incremental equivalent of :func:`scores_to_events` (BL-002 fix).

    The previous implementation rescanned all history on every window and used
    ``last_end - event_end <= merge_gap`` as the pending test. With overlapping
    windows that watermark fired too early: a run could be finalized and emitted,
    then a later run within ``merge_gap`` of its end merged in the batch view and
    was emitted again as a second, overlapping event. This state machine instead
    keeps one open event and finalizes it only when the current window *starts*
    strictly after ``open_end + merge_gap`` — at that point no future window can
    start within the merge gap, so the event's extent is final. Processing is
    O(1) amortized per window (only the open event's score trace is retained).
    """

    config: EventConfig
    recording_id: str
    model_id: str
    emitted: set[str] = field(default_factory=set)
    _open: dict[str, Any] | None = field(default=None, repr=False)
    _last_above: bool = field(default=False, repr=False)

    def _finalize_open(self) -> list[dict[str, Any]]:
        interval, self._open = self._open, None
        if interval is None:
            return []
        if interval["end_time"] - interval["start_time"] < self.config.minimum_duration_seconds:
            return []
        key = event_identity(self.recording_id, self.model_id, interval["start_time"], interval["end_time"])
        if key in self.emitted:
            return []
        self.emitted.add(key)
        interval = dict(interval)
        interval["event_key"] = key
        return [interval]

    def _start_open(self, start: float, end: float, score: float) -> None:
        self._open = {
            "start_time": start,
            "end_time": end,
            "detection_time": end,
            "original_model_score": score,
            "peak_model_score": score,
            "mean_model_score": score,
            "score_trace": [round(score, 6)],
            "last_window_end": end,
        }

    def _extend_open(self, end: float, score: float) -> None:
        assert self._open is not None
        trace = self._open["score_trace"] + [round(score, 6)]
        self._open["score_trace"] = trace
        self._open["end_time"] = end
        self._open["last_window_end"] = end
        self._open["peak_model_score"] = max(float(self._open["peak_model_score"]), score)
        self._open["mean_model_score"] = float(np.mean(trace))

    def update(self, start: float, end: float, score: float, flush: bool = False) -> list[dict[str, Any]]:
        start = float(start)
        end = float(end)
        score = float(score)
        finalized: list[dict[str, Any]] = []
        above = score >= self.config.threshold
        if above:
            if self._open is None:
                self._start_open(start, end, score)
            elif self._last_above or start - float(self._open["end_time"]) <= self.config.merge_gap_seconds:
                # Same run (previous window above threshold), or a new run close
                # enough to bridge into the open event — exactly the batch rules.
                self._extend_open(end, score)
            else:
                finalized.extend(self._finalize_open())
                self._start_open(start, end, score)
        elif self._open is not None and start - float(self._open["end_time"]) > self.config.merge_gap_seconds:
            # Below-threshold watermark: every future window starts at or after
            # this one, so no future run can merge into the open event.
            finalized.extend(self._finalize_open())
        self._last_above = above
        if flush:
            finalized.extend(self._finalize_open())
        return finalized

    def flush(self) -> list[dict[str, Any]]:
        return self._finalize_open()

    def reset(self) -> None:
        self._open = None
        self._last_above = False
        self.emitted.clear()
