"""SQLAlchemy persistence models; demonstration data only, no patient identifiers."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
import uuid

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex}"


class Base(DeclarativeBase):
    pass


class Recording(Base):
    __tablename__ = "recordings"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    subject_id: Mapped[str] = mapped_column(String, index=True)
    display_name: Mapped[str] = mapped_column(String)
    source: Mapped[str] = mapped_column(String, index=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, index=True)
    file_path: Mapped[str] = mapped_column(String)
    storage_format: Mapped[str] = mapped_column(String, default="npz")
    sfreq: Mapped[float] = mapped_column(Float)
    duration: Mapped[float] = mapped_column(Float)
    channels: Mapped[list[str]] = mapped_column(JSON)
    seizures: Mapped[list[list[float]]] = mapped_column(JSON)
    recording_metadata: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    chronological_index: Mapped[int] = mapped_column(Integer, default=0)
    partition: Mapped[str] = mapped_column(String, default="unassigned")
    model_family: Mapped[str] = mapped_column(String, default="synthetic-demo", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ModelVersion(Base):
    __tablename__ = "model_versions"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    parent_id: Mapped[str | None] = mapped_column(ForeignKey("model_versions.id"), nullable=True)
    family: Mapped[str] = mapped_column(String, index=True)
    kind: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String, index=True)
    artifact_path: Mapped[str] = mapped_column(String)
    training_cache_path: Mapped[str | None] = mapped_column(String, nullable=True)
    threshold: Mapped[float] = mapped_column(Float)
    channels: Mapped[list[str]] = mapped_column(JSON)
    feature_names: Mapped[list[str]] = mapped_column(JSON)
    preprocess_config: Mapped[dict[str, Any]] = mapped_column(JSON)
    feature_config: Mapped[dict[str, Any]] = mapped_column(JSON)
    training_config: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    promoted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CandidateEvent(Base):
    __tablename__ = "candidate_events"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: new_id("evt"))
    event_key: Mapped[str] = mapped_column(String, unique=True, index=True)
    recording_id: Mapped[str] = mapped_column(ForeignKey("recordings.id"), index=True)
    model_version_id: Mapped[str] = mapped_column(ForeignKey("model_versions.id"), index=True)
    start_time: Mapped[float] = mapped_column(Float)
    end_time: Mapped[float] = mapped_column(Float)
    detection_time: Mapped[float] = mapped_column(Float)
    original_model_score: Mapped[float] = mapped_column(Float)
    peak_model_score: Mapped[float] = mapped_column(Float)
    mean_model_score: Mapped[float] = mapped_column(Float)
    score_trace: Mapped[list[float]] = mapped_column(JSON, default=list)
    quality: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    contributing_channels: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    review_status: Mapped[str] = mapped_column(String, default="unreviewed", index=True)
    latest_feedback: Mapped[str | None] = mapped_column(String, nullable=True)
    detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    recording: Mapped[Recording] = relationship()
    annotations: Mapped[list["Annotation"]] = relationship(back_populates="event", order_by="Annotation.feedback_at")


class Annotation(Base):
    __tablename__ = "annotations"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: new_id("ann"))
    event_id: Mapped[str] = mapped_column(ForeignKey("candidate_events.id"), index=True)
    recording_id: Mapped[str] = mapped_column(ForeignKey("recordings.id"), index=True)
    model_version_id: Mapped[str] = mapped_column(ForeignKey("model_versions.id"))
    label: Mapped[str] = mapped_column(String)
    source: Mapped[str] = mapped_column(String)
    original_model_score: Mapped[float] = mapped_column(Float)
    feedback_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    review_status: Mapped[str] = mapped_column(String)
    weak_label_weight: Mapped[float] = mapped_column(Float)
    eligible_for_training: Mapped[bool] = mapped_column(Boolean)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    event: Mapped[CandidateEvent] = relationship(back_populates="annotations")


class ModelEvaluation(Base):
    __tablename__ = "model_evaluations"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: new_id("eval"))
    model_version_id: Mapped[str] = mapped_column(ForeignKey("model_versions.id"), index=True)
    recording_id: Mapped[str] = mapped_column(ForeignKey("recordings.id"), index=True)
    partition: Mapped[str] = mapped_column(String)
    metrics: Mapped[dict[str, Any]] = mapped_column(JSON)
    confusion_matrix: Mapped[list[list[int]]] = mapped_column(JSON)
    evaluation_config: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (UniqueConstraint("model_version_id", "recording_id", "partition", name="uq_model_recording_partition"),)


class ChatMessage(Base):
    __tablename__ = "chat_messages"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: new_id("chat"))
    role: Mapped[str] = mapped_column(String)
    content: Mapped[str] = mapped_column(Text)
    tools: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    safety: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SymptomLog(Base):
    __tablename__ = "symptom_logs"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: new_id("sym"))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    description: Mapped[str] = mapped_column(Text)
    severity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MedicationLog(Base):
    __tablename__ = "medication_logs"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: new_id("med"))
    taken_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    medication_name: Mapped[str] = mapped_column(String)
    dose_text: Mapped[str | None] = mapped_column(String, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SleepLog(Base):
    __tablename__ = "sleep_logs"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: new_id("sleep"))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    quality: Mapped[str | None] = mapped_column(String, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Activity(Base):
    __tablename__ = "activities"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: new_id("act"))
    kind: Mapped[str] = mapped_column(String)
    message: Mapped[str] = mapped_column(Text)
    details: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
