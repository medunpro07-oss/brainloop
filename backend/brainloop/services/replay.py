"""Accelerated recorded replay: offline preprocessing + window inference + events.

Replay is explicitly *not* live patient monitoring. The recording is processed
as a finished segment (zero-phase filtering, as documented in
``brainloop.eeg.preprocessing``), features/scores are computed once, and the
resulting frames are then streamed at an accelerated speed. Candidate events
are persisted exactly once per (recording, model, interval) identity.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Iterator

import numpy as np

from ..eeg.preprocessing import preprocess
from ..eeg.types import EEGRecording
from ..modeling.baseline import ModelBundle
from ..modeling.events import EventConfig, OnlineEventTracker, event_identity
from ..persistence.repository import Repository

WAVEFORM_POINTS_PER_WINDOW = 48


def _event_config(model: ModelBundle) -> EventConfig:
    return EventConfig(
        threshold=model.threshold,
        minimum_duration_seconds=float(model.training_config.get("event_minimum_duration_seconds", 4.0)),
        merge_gap_seconds=float(model.training_config.get("event_merge_gap_seconds", 2.0)),
    )


def load_active_or_specified_model(repository: Repository, model_id: str | None, family: str | None = None) -> ModelBundle:
    record = None
    if model_id:
        record = repository.get_model(model_id)
        if record is None:
            raise KeyError(f"Model {model_id!r} not found")
    else:
        actives = [m for m in repository.models(family) if m["status"] == "active"]
        if not actives:
            raise KeyError("No active model available; train or promote a model first")
        actives.sort(key=lambda m: (m.get("promoted_at") or m.get("created_at") or ""), reverse=True)
        record = repository.get_model(actives[0]["id"])
    assert record is not None
    return ModelBundle.load(record.artifact_path)


@dataclass
class ReplayResult:
    recording_id: str
    model_version_id: str
    frames: list[dict[str, Any]] = field(default_factory=list)
    events: list[dict[str, Any]] = field(default_factory=list)
    persisted_event_ids: list[str] = field(default_factory=list)
    _dataset: Any = field(default=None, repr=False)
    _model: Any = field(default=None, repr=False)
    _recording: Any = field(default=None, repr=False)

    def public(self, include_frames: bool = False) -> dict[str, Any]:
        return {
            "recording_id": self.recording_id,
            "model_version_id": self.model_version_id,
            "frame_count": len(self.frames),
            "events": self.events,
            "persisted_event_ids": self.persisted_event_ids,
            "frames": self.frames if include_frames else [],
            "offline_replay_only": True,
            "live_patient_monitoring": False,
            "note": "Recorded offline replay with zero-phase filtering; not live monitoring and not a clinical probability.",
        }


def prepare_replay(repository: Repository, recording_id: str, model_id: str | None = None) -> ReplayResult:
    """Compute waveform frames + scores for a recording (events not yet emitted).

    Event emission/persistence happens in :func:`run_tracker` so that both the
    synchronous REST replay and the streaming WebSocket share one code path.
    """
    recording_record = repository.get_recording(recording_id)
    if recording_record is None:
        raise KeyError(f"Recording {recording_id!r} not found")
    model = load_active_or_specified_model(repository, model_id, family=recording_record.model_family)
    recording: EEGRecording = repository.load_recording(recording_id)
    if recording.channel_names != model.channel_names:
        raise ValueError(
            f"Recording channels {recording.channel_names} do not exactly match model {model.model_id} "
            f"channels {model.channel_names}; explicit remapping is required"
        )

    preprocessed_data, _notices = preprocess(recording.data, recording.sfreq, model.preprocess_config)

    from ..modeling.adaptation import features_for_recording

    dataset = features_for_recording(recording, model)
    scores = model.score_features(dataset.X)
    result = ReplayResult(
        recording_id=recording.recording_id, model_version_id=model.model_id,
        _dataset=dataset, _model=model, _recording=recording,
    )
    for index, (start, end, score) in enumerate(zip(dataset.starts, dataset.ends, scores)):
        first = int(round(float(start) * recording.sfreq))
        width = int(round(float(end - start) * recording.sfreq))
        segment = preprocessed_data[:, first:first + width]
        if segment.shape[1] > WAVEFORM_POINTS_PER_WINDOW:
            take = np.linspace(0, segment.shape[1] - 1, WAVEFORM_POINTS_PER_WINDOW).round().astype(int)
            segment = segment[:, take]
        quality = dataset.quality[index] if index < len(dataset.quality) else {}
        result.frames.append({
            "type": "frame",
            "window_index": int(index),
            "start_time": float(start),
            "end_time": float(end),
            "score": float(score),
            "threshold": model.threshold,
            "above_threshold": bool(float(score) >= model.threshold),
            "quality_status": quality.get("status", "unknown") if isinstance(quality, dict) else "unknown",
            "waveform": {
                "channels": recording.channel_names,
                "sfreq": recording.sfreq,
                "samples": [[round(float(v), 3) for v in row] for row in segment],
            },
        })
    return result


def _persist_event(result: ReplayResult, repository: Repository, interval: dict[str, Any]) -> dict[str, Any]:
    model: ModelBundle = result._model
    dataset = result._dataset
    detection_index = int(np.argmin(np.abs(dataset.ends - interval["detection_time"])))
    quality = dataset.quality[detection_index] if detection_index < len(dataset.quality) else {}
    quality_summary = {
        "status": quality.get("status", "unknown") if isinstance(quality, dict) else "unknown",
        "flagged_channels": quality.get("flagged_channels", []) if isinstance(quality, dict) else [],
        "seizure_overlap_fraction": quality.get("seizure_overlap_fraction") if isinstance(quality, dict) else None,
        "message": "Quality flags are warnings, not diagnoses.",
    }
    contributions = model.channel_attributions(dataset.X[detection_index:detection_index + 1])
    values = {
        "event_key": interval.get("event_key") or event_identity(result.recording_id, result.model_version_id, interval["start_time"], interval["end_time"]),
        "recording_id": result.recording_id,
        "model_version_id": result.model_version_id,
        "start_time": interval["start_time"],
        "end_time": interval["end_time"],
        "detection_time": interval["detection_time"],
        "original_model_score": interval["original_model_score"],
        "peak_model_score": interval["peak_model_score"],
        "mean_model_score": interval["mean_model_score"],
        "score_trace": interval["score_trace"],
        "quality": quality_summary,
        "contributing_channels": contributions,
    }
    event, created = repository.create_or_get_event(values)
    event_dict = {
        "id": event.id, "event_key": values["event_key"], "created": created,
        "recording_id": result.recording_id, "model_version_id": result.model_version_id,
        "start_time": values["start_time"], "end_time": values["end_time"],
        "detection_time": values["detection_time"],
        "original_model_score": values["original_model_score"],
        "peak_model_score": values["peak_model_score"],
        "mean_model_score": values["mean_model_score"],
        "score_trace": values["score_trace"],
        "quality": quality_summary, "contributing_channels": contributions,
    }
    result.events.append(event_dict)
    if created:
        result.persisted_event_ids.append(event.id)
    return event_dict


def iter_replay_messages(result: ReplayResult, repository: Repository) -> Iterator[dict[str, Any]]:
    """Run the online event tracker over prepared frames, yielding frames and,
    as they finalize, persisted candidate-event messages. Ends with 'done'."""
    model: ModelBundle = result._model
    tracker = OnlineEventTracker(_event_config(model), result.recording_id, result.model_version_id)
    for frame in result.frames:
        yield frame
        for interval in tracker.update(frame["start_time"], frame["end_time"], frame["score"]):
            event = _persist_event(result, repository, interval)
            yield {"type": "event", **event}
    for interval in tracker.flush():
        event = _persist_event(result, repository, interval)
        yield {"type": "event", **event}
    yield {
        "type": "done",
        "recording_id": result.recording_id,
        "model_version_id": result.model_version_id,
        "frame_count": len(result.frames),
        "events": result.events,
        "persisted_event_ids": result.persisted_event_ids,
        "offline_replay_only": True,
        "live_patient_monitoring": False,
    }


def replay_recording(
    repository: Repository,
    recording_id: str,
    model_id: str | None = None,
    include_frames: bool = False,
) -> dict[str, Any]:
    """Synchronous replay: compute frames, persist events, return summary."""
    result = prepare_replay(repository, recording_id, model_id=model_id)
    for _message in iter_replay_messages(result, repository):
        pass
    return result.public(include_frames=include_frames)
