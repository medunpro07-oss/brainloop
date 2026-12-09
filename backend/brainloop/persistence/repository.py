"""Typed persistence operations shared by API, replay, adaptation and BrainChat."""
from __future__ import annotations

from datetime import datetime, time, timezone
import json
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from ..eeg.types import EEGRecording
from .models import (
    Activity, Annotation, CandidateEvent, ChatMessage, MedicationLog, ModelEvaluation,
    ModelVersion, Recording, SleepLog, SymptomLog, utcnow,
)


def iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat()


def _aware(value: datetime) -> datetime:
    """Normalize SQLite-loaded (naive) and in-session (aware) timestamps for sorting."""
    return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)


def recording_dict(item: Recording) -> dict[str, Any]:
    return {
        "id": item.id, "subject_id": item.subject_id, "display_name": item.display_name,
        "source": item.source, "is_synthetic": item.is_synthetic, "file_path": item.file_path,
        "storage_format": item.storage_format, "sfreq": item.sfreq, "duration": item.duration,
        "channels": item.channels, "seizures": item.seizures, "metadata": item.recording_metadata,
        "chronological_index": item.chronological_index, "partition": item.partition,
        "model_family": item.model_family, "created_at": iso(item.created_at),
    }


def model_dict(item: ModelVersion) -> dict[str, Any]:
    return {
        "id": item.id, "parent_id": item.parent_id, "family": item.family, "kind": item.kind,
        "status": item.status, "artifact_path": item.artifact_path,
        "training_cache_path": item.training_cache_path, "threshold": item.threshold,
        "channels": item.channels, "preprocess_config": item.preprocess_config,
        "feature_config": item.feature_config, "training_config": item.training_config,
        "created_at": iso(item.created_at), "promoted_at": iso(item.promoted_at),
    }


def event_dict(item: CandidateEvent) -> dict[str, Any]:
    return {
        "id": item.id, "event_key": item.event_key, "recording_id": item.recording_id,
        "recording_name": item.recording.display_name if item.recording else item.recording_id,
        "source": item.recording.source if item.recording else "unknown",
        "is_synthetic": item.recording.is_synthetic if item.recording else False,
        "model_version_id": item.model_version_id, "start_time": item.start_time,
        "end_time": item.end_time, "duration": item.end_time - item.start_time,
        "detection_time": item.detection_time, "original_model_score": item.original_model_score,
        "peak_model_score": item.peak_model_score, "mean_model_score": item.mean_model_score,
        "score_trace": item.score_trace, "quality": item.quality,
        "contributing_channels": item.contributing_channels, "review_status": item.review_status,
        "latest_feedback": item.latest_feedback, "detected_at": iso(item.detected_at),
        "annotations": [annotation_dict(annotation) for annotation in item.annotations],
    }


def annotation_dict(item: Annotation) -> dict[str, Any]:
    return {
        "id": item.id, "event_id": item.event_id, "recording_id": item.recording_id,
        "model_version_id": item.model_version_id, "label": item.label, "source": item.source,
        "original_model_score": item.original_model_score, "feedback_at": iso(item.feedback_at),
        "review_status": item.review_status, "weak_label_weight": item.weak_label_weight,
        "eligible_for_training": item.eligible_for_training, "notes": item.notes,
    }


def evaluation_dict(item: ModelEvaluation) -> dict[str, Any]:
    return {
        "id": item.id, "model_version_id": item.model_version_id, "recording_id": item.recording_id,
        "partition": item.partition, "metrics": item.metrics, "confusion_matrix": item.confusion_matrix,
        "evaluation_config": item.evaluation_config, "created_at": iso(item.created_at),
    }


class Repository:
    def __init__(self, session_factory: sessionmaker[Session]):
        self.session_factory = session_factory

    def activity(self, kind: str, message: str, details: dict[str, Any] | None = None) -> None:
        with self.session_factory() as session:
            session.add(Activity(kind=kind, message=message, details=details or {}))
            session.commit()

    def recent_activity(self, limit: int = 12) -> list[dict[str, Any]]:
        with self.session_factory() as session:
            items = session.scalars(select(Activity).order_by(Activity.created_at.desc()).limit(limit)).all()
            return [{"id": x.id, "kind": x.kind, "message": x.message, "details": x.details, "created_at": iso(x.created_at)} for x in items]

    def save_recording(self, recording: EEGRecording, path: str, chronological_index: int, partition: str, model_family: str, storage_format: str = "npz") -> Recording:
        with self.session_factory() as session:
            item = session.get(Recording, recording.recording_id) or Recording(id=recording.recording_id)
            item.subject_id = recording.subject_id
            item.display_name = recording.recording_id.replace("_", " ")
            item.source = recording.source
            item.is_synthetic = recording.is_synthetic
            item.file_path = path
            item.storage_format = storage_format
            item.sfreq = recording.sfreq
            item.duration = recording.duration
            item.channels = recording.channel_names
            item.seizures = [list(interval) for interval in recording.seizures]
            item.recording_metadata = recording.metadata
            item.chronological_index = chronological_index
            item.partition = partition
            item.model_family = model_family
            session.add(item)
            session.commit()
            return item

    def recordings(self, model_family: str | None = None) -> list[dict[str, Any]]:
        with self.session_factory() as session:
            query = select(Recording).order_by(Recording.chronological_index, Recording.id)
            if model_family:
                query = query.where(Recording.model_family == model_family)
            return [recording_dict(item) for item in session.scalars(query).all()]

    def get_recording(self, recording_id: str) -> Recording | None:
        with self.session_factory() as session:
            return session.get(Recording, recording_id)

    def load_recording(self, recording_id: str) -> EEGRecording:
        item = self.get_recording(recording_id)
        if item is None:
            raise KeyError(f"Recording {recording_id!r} not found")
        if item.storage_format == "npz":
            return EEGRecording.load_npz(item.file_path)
        if item.storage_format == "chbmit":
            from ..eeg.dataset import prepare_recording
            from pathlib import Path
            return prepare_recording(Path(item.file_path).parent.parent, recording_id)
        if item.storage_format == "edf":
            from ..eeg.io import read_edf
            return read_edf(item.file_path, recording_id=item.id, subject_id=item.subject_id, seizures=[tuple(x) for x in item.seizures], channels=item.channels)
        if item.storage_format == "csv":
            from ..eeg.io import read_csv_eeg
            return read_csv_eeg(item.file_path, recording_id=item.id, subject_id=item.subject_id, seizures=[tuple(x) for x in item.seizures], channels=item.channels)
        raise ValueError(f"Unsupported storage format {item.storage_format}")

    def save_model(self, values: dict[str, Any], preserve_existing_status: bool = True) -> ModelVersion:
        with self.session_factory() as session:
            item = session.get(ModelVersion, values["id"])
            if item is None:
                item = ModelVersion(**values)
            else:
                status = item.status
                for key, value in values.items():
                    setattr(item, key, value)
                if preserve_existing_status:
                    item.status = status
            session.add(item)
            session.commit()
            return item

    def models(self, family: str | None = None) -> list[dict[str, Any]]:
        with self.session_factory() as session:
            query = select(ModelVersion).order_by(ModelVersion.created_at.asc())
            if family:
                query = query.where(ModelVersion.family == family)
            return [model_dict(item) for item in session.scalars(query).all()]

    def get_model(self, model_id: str) -> ModelVersion | None:
        with self.session_factory() as session:
            return session.get(ModelVersion, model_id)

    def active_model(self, family: str) -> ModelVersion | None:
        with self.session_factory() as session:
            return session.scalar(select(ModelVersion).where(ModelVersion.family == family, ModelVersion.status == "active").order_by(ModelVersion.promoted_at.desc()))

    def create_or_get_event(self, values: dict[str, Any]) -> tuple[CandidateEvent, bool]:
        with self.session_factory() as session:
            existing = session.scalar(select(CandidateEvent).where(CandidateEvent.event_key == values["event_key"]))
            if existing is not None:
                _ = existing.recording, existing.annotations
                return existing, False
            item = CandidateEvent(**values)
            session.add(item)
            try:
                session.commit()
            except Exception:
                # BL-009: a concurrent REST/WS replay may have inserted the same
                # event_key first. Roll back and return the winner instead of
                # propagating a uniqueness violation to the caller.
                session.rollback()
                existing = session.scalar(select(CandidateEvent).where(CandidateEvent.event_key == values["event_key"]))
                if existing is None:
                    raise
                _ = existing.recording, existing.annotations
                return existing, False
            _ = item.recording, item.annotations
            return item, True

    def events(self, recording_id: str | None = None, review_status: str | None = None, limit: int = 250) -> list[dict[str, Any]]:
        with self.session_factory() as session:
            query = select(CandidateEvent).order_by(CandidateEvent.detected_at.desc()).limit(limit)
            if recording_id:
                query = query.where(CandidateEvent.recording_id == recording_id)
            if review_status:
                query = query.where(CandidateEvent.review_status == review_status)
            return [event_dict(item) for item in session.scalars(query).unique().all()]

    def get_event(self, event_id: str) -> CandidateEvent | None:
        with self.session_factory() as session:
            item = session.get(CandidateEvent, event_id)
            if item:
                _ = item.recording, item.annotations
            return item

    def annotate(self, event_id: str, label: str, source: str, notes: str | None = None) -> dict[str, Any]:
        if label not in {"yes", "no", "uncertain"}:
            raise ValueError("Feedback label must be yes, no, or uncertain")
        if source not in {"patient", "clinician", "demonstration_patient", "simulated_annotation"}:
            raise ValueError("Unsupported annotation source")
        with self.session_factory() as session:
            event = session.get(CandidateEvent, event_id)
            if event is None:
                raise KeyError("Candidate event not found")
            eligible = label in {"yes", "no"}
            weight = 1.0 if source == "clinician" and eligible else (0.35 if eligible else 0.0)
            review_status = "clinician_reviewed" if source == "clinician" else "patient_reviewed"
            annotation = Annotation(
                event_id=event.id, recording_id=event.recording_id, model_version_id=event.model_version_id,
                label=label, source=source, original_model_score=event.original_model_score,
                review_status=review_status, weak_label_weight=weight,
                eligible_for_training=eligible, notes=notes,
            )
            session.add(annotation)
            session.flush()
            # BL-004: a clinician (authoritative) annotation is never silently
            # overridden by later patient/demo/simulated feedback. The effective
            # latest feedback is the latest clinician label when one exists.
            annotations = sorted(event.annotations, key=lambda item: _aware(item.feedback_at))
            clinician = [a for a in annotations if a.source == "clinician"]
            effective = clinician[-1] if clinician else annotation
            event.latest_feedback = effective.label
            event.review_status = "clinician_reviewed" if clinician else review_status
            session.add(Activity(kind="feedback", message=f"{source.replace('_', ' ').title()} recorded {label!r} feedback", details={"event_id": event.id, "recording_id": event.recording_id}))
            session.commit()
            return event_dict(event)

    def eligible_feedback(self, evaluation_recording_id: str, family: str, subject_id: str | None = None) -> list[dict[str, Any]]:
        """Return eligible labels strictly before the evaluation recording.

        BL-004: when ``subject_id`` is given, feedback is restricted to that
        (personalization) subject's recordings — unrelated patients sharing a
        model family are never combined. The authoritative annotation per event
        is the latest clinician label when one exists; otherwise the latest
        label. Uncertain/unanswered events are excluded. Patient/demo/simulated
        labels are weak supervision (weight < 1), not ground truth.
        """
        with self.session_factory() as session:
            evaluation_recording = session.get(Recording, evaluation_recording_id)
            if evaluation_recording is None:
                raise KeyError("Evaluation recording not found")
            query = (
                select(CandidateEvent).join(Recording, CandidateEvent.recording_id == Recording.id).where(
                    Recording.model_family == family,
                    Recording.chronological_index < evaluation_recording.chronological_index,
                    CandidateEvent.recording_id != evaluation_recording_id,
                ).order_by(CandidateEvent.detected_at)
            )
            if subject_id is not None:
                query = query.where(Recording.subject_id == subject_id)
            events = session.scalars(query).unique().all()
            result: list[dict[str, Any]] = []
            for event in events:
                annotations = sorted(event.annotations, key=lambda item: _aware(item.feedback_at))
                if not annotations:
                    continue
                clinician = [a for a in annotations if a.source == "clinician"]
                chosen = clinician[-1] if clinician else annotations[-1]
                if not chosen.eligible_for_training or chosen.label not in {"yes", "no"}:
                    continue
                result.append({
                    "event_id": event.id, "recording_id": event.recording_id,
                    "start": event.start_time, "end": event.end_time,
                    "label": 1 if chosen.label == "yes" else 0,
                    "weight": chosen.weak_label_weight, "source": chosen.source,
                    "feedback_at": iso(chosen.feedback_at),
                })
            return result

    def record_evaluation(self, values: dict[str, Any]) -> dict[str, Any]:
        with self.session_factory() as session:
            item = session.scalar(select(ModelEvaluation).where(
                ModelEvaluation.model_version_id == values["model_version_id"],
                ModelEvaluation.recording_id == values["recording_id"],
                ModelEvaluation.partition == values["partition"],
            ))
            if item is None:
                item = ModelEvaluation(**values)
            else:
                item.metrics = values["metrics"]
                item.confusion_matrix = values["confusion_matrix"]
                item.evaluation_config = values["evaluation_config"]
                item.created_at = utcnow()
            session.add(item)
            try:
                session.commit()
            except Exception:
                # BL-009: concurrent upsert of the same (model, recording,
                # partition) evaluation — roll back and update the winner row.
                session.rollback()
                item = session.scalar(select(ModelEvaluation).where(
                    ModelEvaluation.model_version_id == values["model_version_id"],
                    ModelEvaluation.recording_id == values["recording_id"],
                    ModelEvaluation.partition == values["partition"],
                ))
                if item is None:
                    raise
                item.metrics = values["metrics"]
                item.confusion_matrix = values["confusion_matrix"]
                item.evaluation_config = values["evaluation_config"]
                item.created_at = utcnow()
                session.commit()
            return evaluation_dict(item)

    def evaluations(self, recording_id: str | None = None, family: str | None = None) -> list[dict[str, Any]]:
        with self.session_factory() as session:
            query = select(ModelEvaluation).order_by(ModelEvaluation.created_at.desc())
            if recording_id:
                query = query.where(ModelEvaluation.recording_id == recording_id)
            items = session.scalars(query).all()
            result = []
            for item in items:
                model = session.get(ModelVersion, item.model_version_id)
                if family and (model is None or model.family != family):
                    continue
                values = evaluation_dict(item)
                values["model_kind"] = model.kind if model else "unknown"
                values["model_status"] = model.status if model else "unknown"
                result.append(values)
            return result

    def promotion_gate(self, model_id: str) -> dict[str, Any]:
        """BL-005 transparent research acceptance gate for a personalized candidate.

        Compares the candidate with its parent baseline on the identical
        evaluation recording under the predeclared criteria in
        ``modeling.validation.RESEARCH_ACCEPTANCE_CRITERIA``. Baselines have no
        gate (promotion of a baseline is the rollback path).
        """
        from ..modeling.validation import promotion_gate_report

        with self.session_factory() as session:
            target = session.get(ModelVersion, model_id)
            if target is None:
                raise KeyError("Model version not found")
            if target.kind != "personalized":
                return {
                    "passed": True, "reasons": [], "candidate_model_id": model_id,
                    "parent_model_id": target.parent_id, "manual_promotion_only": True,
                    "note": "Baseline models are not gated; promoting a baseline is the rollback path.",
                }
            # BL-005: judge on the predeclared primary evaluation recording from
            # partition-validation evidence, never on whichever evaluation happens
            # to be newest (that would let a favourable secondary recording shop
            # the gate). Fall back to the latest evaluation only if unrecorded.
            evidence = (target.training_config or {}).get("partition_validation") or {}
            primary_recording = evidence.get("evaluation_recording_id")
            cand_query = select(ModelEvaluation).where(ModelEvaluation.model_version_id == model_id)
            if primary_recording:
                cand_query = cand_query.where(ModelEvaluation.recording_id == primary_recording)
            cand_eval = session.scalar(cand_query.order_by(ModelEvaluation.created_at.desc()))
            parent_metrics = None
            parent_recording_id = None
            if cand_eval is not None and target.parent_id:
                parent_eval = session.scalar(
                    select(ModelEvaluation).where(
                        ModelEvaluation.model_version_id == target.parent_id,
                        ModelEvaluation.recording_id == cand_eval.recording_id,
                    ).order_by(ModelEvaluation.created_at.desc())
                )
                if parent_eval is not None:
                    parent_metrics = parent_eval.metrics
                    parent_recording_id = parent_eval.recording_id
            return promotion_gate_report(
                candidate_model_id=model_id,
                parent_model_id=target.parent_id,
                candidate_training_config=target.training_config or {},
                candidate_metrics=cand_eval.metrics if cand_eval else None,
                parent_metrics=parent_metrics,
                candidate_evaluation_recording_id=cand_eval.recording_id if cand_eval else None,
                parent_evaluation_recording_id=parent_recording_id,
            )

    def promote_model(self, model_id: str, reason: str = "manual_promotion") -> dict[str, Any]:
        with self.session_factory() as session:
            target = session.get(ModelVersion, model_id)
            if target is None:
                raise KeyError("Model version not found")
            if target.kind == "personalized":
                gate = self.promotion_gate(model_id)
                if not gate["passed"]:
                    raise ValueError(
                        "Promotion gate failed (BL-005): " + "; ".join(gate["reasons"])
                        + ". The candidate remains inspectable; the baseline stays active."
                    )
            current = session.scalar(select(ModelVersion).where(ModelVersion.family == target.family, ModelVersion.status == "active"))
            if current and current.id != target.id:
                current.status = "archived"
            target.status = "active"
            target.promoted_at = utcnow()
            session.add(Activity(kind="model_promotion", message=f"Model {target.id} activated ({reason})", details={"model_id": target.id, "previous_model_id": current.id if current else None}))
            session.commit()
            return model_dict(target)

    def statistics(self) -> dict[str, Any]:
        with self.session_factory() as session:
            total = session.scalar(select(func.count(CandidateEvent.id))) or 0
            reviewed = session.scalar(select(func.count(CandidateEvent.id)).where(CandidateEvent.latest_feedback.is_not(None))) or 0
            counts = {label: session.scalar(select(func.count(CandidateEvent.id)).where(CandidateEvent.latest_feedback == label)) or 0 for label in ("yes", "no", "uncertain")}
            active_recording = session.scalar(select(Recording).where(Recording.partition == "adaptation").order_by(Recording.chronological_index.desc()))
            models = session.scalars(select(ModelVersion).where(ModelVersion.status == "active")).all()
            return {
                "candidate_events": total, "reviewed_events": reviewed,
                "confirmed_events": counts["yes"], "rejected_events": counts["no"], "uncertain_events": counts["uncertain"],
                "active_recording": recording_dict(active_recording) if active_recording else None,
                "active_models": [model_dict(model) for model in models],
                "research_use_only": True, "live_patient_monitoring": False,
            }

    def add_chat(self, role: str, content: str, tools: list[dict[str, Any]] | None = None, safety: dict[str, Any] | None = None) -> None:
        with self.session_factory() as session:
            session.add(ChatMessage(role=role, content=content, tools=tools or [], safety=safety or {}))
            session.commit()

    def chat_history(self, limit: int = 50) -> list[dict[str, Any]]:
        with self.session_factory() as session:
            items = session.scalars(select(ChatMessage).order_by(ChatMessage.created_at.desc()).limit(limit)).all()
            return [{"id": x.id, "role": x.role, "content": x.content, "tools": x.tools, "created_at": iso(x.created_at)} for x in reversed(items)]

    def add_symptom(self, description: str, severity: int | None = None) -> dict[str, Any]:
        with self.session_factory() as session:
            item = SymptomLog(description=description, severity=severity)
            session.add(item)
            session.commit()
            return {"id": item.id, "description": item.description, "severity": item.severity, "occurred_at": iso(item.occurred_at)}

    def symptoms(self) -> list[dict[str, Any]]:
        with self.session_factory() as session:
            items = session.scalars(select(SymptomLog).order_by(SymptomLog.occurred_at.desc()).limit(100)).all()
            return [{"id": x.id, "description": x.description, "severity": x.severity, "occurred_at": iso(x.occurred_at)} for x in items]

    def add_medication(self, values: dict[str, Any]) -> dict[str, Any]:
        with self.session_factory() as session:
            item = MedicationLog(**values)
            session.add(item)
            session.commit()
            return {"id": item.id, "taken_at": iso(item.taken_at), "medication_name": item.medication_name, "dose_text": item.dose_text, "notes": item.notes}

    def add_sleep(self, values: dict[str, Any]) -> dict[str, Any]:
        with self.session_factory() as session:
            if values["ended_at"] <= values["started_at"]:
                raise ValueError("Sleep end must be after start")
            item = SleepLog(**values)
            session.add(item)
            session.commit()
            return {"id": item.id, "started_at": iso(item.started_at), "ended_at": iso(item.ended_at), "quality": item.quality, "notes": item.notes}

    def medications(self) -> list[dict[str, Any]]:
        with self.session_factory() as session:
            items = session.scalars(select(MedicationLog).order_by(MedicationLog.taken_at.desc()).limit(100)).all()
            return [{"id": x.id, "taken_at": iso(x.taken_at), "medication_name": x.medication_name, "dose_text": x.dose_text, "notes": x.notes, "created_at": iso(x.created_at)} for x in items]

    def sleeps(self) -> list[dict[str, Any]]:
        with self.session_factory() as session:
            items = session.scalars(select(SleepLog).order_by(SleepLog.ended_at.desc()).limit(100)).all()
            return [{"id": x.id, "started_at": iso(x.started_at), "ended_at": iso(x.ended_at), "quality": x.quality, "notes": x.notes, "created_at": iso(x.created_at)} for x in items]
