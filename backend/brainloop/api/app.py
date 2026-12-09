"""FastAPI application: REST + WebSocket replay for BrainLoop v0.1.

Research prototype only — every payload carries the offline/research framing
from MISSION.md. This app performs no live patient monitoring.
"""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .. import __version__
from ..config import Settings, get_settings
from ..persistence.db import SessionLocal, init_database
from ..persistence.repository import Repository
from ..services.chat import answer_question
from ..services.demo import apply_demonstration_feedback, seed_demo, train_synthetic_baseline
from ..services.replay import iter_replay_messages, prepare_replay, replay_recording


def get_repository() -> Repository:
    return Repository(SessionLocal)


# ------------------------------------------------------------------ schemas --
class AnnotateRequest(BaseModel):
    label: str = Field(description="yes | no | uncertain")
    source: str = Field(default="patient", description="patient | clinician | demonstration_patient")
    notes: str | None = None


class PromoteRequest(BaseModel):
    reason: str = "manual_promotion"


class ReplayRequest(BaseModel):
    recording_id: str
    model_id: str | None = None
    include_frames: bool = False


class TrainPersonalizedRequest(BaseModel):
    baseline_id: str
    evaluation_recording_id: str
    evaluation_kind: str = "final_held_out_cross_subject"


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)


class SymptomCreate(BaseModel):
    description: str = Field(min_length=1, max_length=500)
    severity: int | None = Field(default=None, ge=1, le=10)


class MedicationCreate(BaseModel):
    taken_at: datetime
    medication_name: str = Field(min_length=1, max_length=200)
    dose_text: str | None = None
    notes: str | None = None


class SleepCreate(BaseModel):
    started_at: datetime
    ended_at: datetime
    quality: str | None = None
    notes: str | None = None


class DemoFeedbackRequest(BaseModel):
    recording_id: str = "synthetic_demo_adaptation"


# --------------------------------------------------------------------- app ---
def create_app(settings: Settings | None = None, repository: Repository | None = None) -> FastAPI:
    settings = settings or get_settings()
    repo_override = repository

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        settings.ensure_directories()
        init_database()
        if settings.auto_seed_demo and repo_override is None:
            repo = Repository(SessionLocal)
            if not repo.recordings():
                # Training the synthetic baseline at startup blocks briefly;
                # done in a thread so the event loop can serve health checks.
                await asyncio.to_thread(seed_demo, repo, settings)
        yield

    app = FastAPI(
        title="BrainLoop v0.1 (research prototype — not for clinical use)",
        version=__version__,
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def repo_dep() -> Repository:
        return repo_override or get_repository()

    app.state.settings = settings

    def _http(exc: Exception) -> HTTPException:
        if isinstance(exc, KeyError):
            return HTTPException(status_code=404, detail=str(exc).strip("'"))
        if isinstance(exc, ValueError):
            return HTTPException(status_code=400, detail=str(exc))
        return HTTPException(status_code=500, detail=str(exc))

    @app.get("/health")
    def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "service": "brainloop",
            "version": __version__,
            "research_use_only": True,
            "live_patient_monitoring": False,
        }

    @app.get("/")
    def root() -> dict[str, Any]:
        return {
            "service": "BrainLoop research prototype",
            "version": __version__,
            "research_use_only": True,
            "live_patient_monitoring": False,
            "docs": "/docs",
            "note": "Offline recorded-replay research tool. Not a medical device.",
        }

    # ------------------------------- stats / recordings --------------------
    @app.get("/api/stats")
    def stats(repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        return repo.statistics()

    @app.get("/api/recordings")
    def recordings(model_family: str | None = None, repo: Repository = Depends(repo_dep)) -> list[dict[str, Any]]:
        return repo.recordings(model_family)

    @app.get("/api/recordings/{recording_id}")
    def recording(recording_id: str, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        item = repo.get_recording(recording_id)
        if item is None:
            raise HTTPException(status_code=404, detail=f"Recording {recording_id!r} not found")
        from ..persistence.repository import recording_dict

        return recording_dict(item)

    @app.get("/api/recordings/{recording_id}/waveform")
    def waveform(recording_id: str, start: float = 0.0, end: float | None = None,
                 max_points: int = Query(400, ge=10, le=5000),
                 repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        """Raw (unfiltered) waveform segment, downsampled for charting."""
        try:
            recording = repo.load_recording(recording_id)
        except Exception as exc:
            raise _http(exc) from exc
        end = recording.duration if end is None else min(end, recording.duration)
        if end <= start or start < 0:
            raise HTTPException(status_code=400, detail="Require 0 <= start < end <= duration")
        first = int(start * recording.sfreq)
        last = int(end * recording.sfreq)
        segment = recording.data[:, first:last]
        if segment.shape[1] > max_points:
            import numpy as np

            take = np.linspace(0, segment.shape[1] - 1, max_points).round().astype(int)
            segment = segment[:, take]
        return {
            "recording_id": recording_id,
            "is_synthetic": recording.is_synthetic,
            "source": recording.source,
            "start_time": start,
            "end_time": end,
            "sfreq": recording.sfreq,
            "channels": recording.channel_names,
            "samples": [[round(float(v), 3) for v in row] for row in segment],
            "seizures": [list(s) for s in recording.seizures],
            "note": "Raw stored samples (uV), downsampled for display. Synthetic annotations are generator metadata, not clinical evidence.",
        }

    # ----------------------------------- models ----------------------------
    @app.get("/api/models")
    def models(family: str | None = None, repo: Repository = Depends(repo_dep)) -> list[dict[str, Any]]:
        return repo.models(family)

    @app.get("/api/models/active")
    def active_models(family: str | None = None, repo: Repository = Depends(repo_dep)) -> list[dict[str, Any]]:
        return [m for m in repo.models(family) if m["status"] == "active"]

    @app.post("/api/models/train-baseline")
    async def train_baseline_endpoint(repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        try:
            from ..services.demo import ensure_synthetic_recordings

            ensure_synthetic_recordings(repo, settings)
            return await asyncio.to_thread(train_synthetic_baseline, repo, settings)
        except Exception as exc:
            raise _http(exc) from exc

    @app.get("/api/models/{model_id}/promotion-gate")
    def promotion_gate(model_id: str, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        try:
            return repo.promotion_gate(model_id)
        except Exception as exc:
            raise _http(exc) from exc

    @app.post("/api/models/{model_id}/promote")
    def promote(model_id: str, body: PromoteRequest, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        try:
            return repo.promote_model(model_id, body.reason)
        except Exception as exc:
            raise _http(exc) from exc

    @app.post("/api/adaptation/train-evaluate")
    async def train_personalized(body: TrainPersonalizedRequest, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        from ..modeling.adaptation import train_and_evaluate_personalized

        try:
            return await asyncio.to_thread(
                train_and_evaluate_personalized, repo, body.baseline_id, body.evaluation_recording_id,
                settings.random_seed, body.evaluation_kind,
            )
        except Exception as exc:
            raise _http(exc) from exc

    @app.get("/api/evaluations")
    def evaluations(recording_id: str | None = None, family: str | None = None, repo: Repository = Depends(repo_dep)) -> list[dict[str, Any]]:
        return repo.evaluations(recording_id, family)

    # ------------------------------------ events ---------------------------
    @app.get("/api/events")
    def events(recording_id: str | None = None, review_status: str | None = None,
               limit: int = Query(250, ge=1, le=1000), repo: Repository = Depends(repo_dep)) -> list[dict[str, Any]]:
        return repo.events(recording_id, review_status, limit)

    @app.get("/api/events/{event_id}")
    def event(event_id: str, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        from ..persistence.repository import event_dict

        item = repo.get_event(event_id)
        if item is None:
            raise HTTPException(status_code=404, detail="Candidate event not found")
        return event_dict(item)

    @app.post("/api/events/{event_id}/annotations")
    def annotate(event_id: str, body: AnnotateRequest, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        try:
            return repo.annotate(event_id, body.label, body.source, body.notes)
        except Exception as exc:
            raise _http(exc) from exc

    # ------------------------------------ replay ---------------------------
    @app.post("/api/replay")
    async def replay(body: ReplayRequest, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        try:
            return await asyncio.to_thread(replay_recording, repo, body.recording_id, body.model_id, body.include_frames)
        except Exception as exc:
            raise _http(exc) from exc

    @app.websocket("/ws/replay/{recording_id}")
    async def ws_replay(websocket: WebSocket, recording_id: str, model_id: str | None = None,
                         speed: float = Query(8.0, ge=0.1, le=240)) -> None:
        """Stream precomputed replay frames at `speed`x (window seconds = 1/speed).

        Frames are computed once (offline preprocessing + inference), then
        streamed; the online event tracker runs as frames pass and finalized
        events are persisted and emitted immediately.
        """
        await websocket.accept()
        repo = repo_override or get_repository()
        try:
            result = await asyncio.to_thread(prepare_replay, repo, recording_id, model_id)
        except Exception as exc:
            await websocket.send_json({"type": "error", "detail": str(exc)})
            await websocket.close(code=1008)
            return
        # Wall-clock delay per 1-second window at the requested speed,
        # capped so very fast speeds still yield a usable stream.
        delay = min(1.0 / speed, 0.25)
        try:
            for message in iter_replay_messages(result, repo):
                await websocket.send_json(message)
                if message.get("type") == "frame":
                    await asyncio.sleep(delay)
            await websocket.close()
        except WebSocketDisconnect:
            return

    # ------------------------------------ demo -----------------------------
    @app.post("/api/demo/seed")
    async def seed(repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        try:
            return await asyncio.to_thread(seed_demo, repo, settings)
        except Exception as exc:
            raise _http(exc) from exc

    @app.post("/api/demo/feedback")
    def demo_feedback(body: DemoFeedbackRequest, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        try:
            return apply_demonstration_feedback(repo, body.recording_id)
        except Exception as exc:
            raise _http(exc) from exc

    @app.get("/api/activity")
    def activity(limit: int = Query(30, ge=1, le=200), repo: Repository = Depends(repo_dep)) -> list[dict[str, Any]]:
        return repo.recent_activity(limit)

    # ------------------------------------ chat -----------------------------
    @app.post("/api/chat")
    def chat(body: ChatRequest, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        answer = answer_question(repo, settings, body.message)
        repo.add_chat("user", body.message)
        repo.add_chat("assistant", answer["response"], tools=answer["tools"], safety=answer["safety"])
        return {
            "response": answer["response"],
            "tools": answer["tools"],
            "safety": answer["safety"],
            "provider": answer["provider"],
            "research_use_only": True,
        }

    @app.get("/api/chat/history")
    def chat_history(limit: int = Query(50, ge=1, le=200), repo: Repository = Depends(repo_dep)) -> list[dict[str, Any]]:
        return repo.chat_history(limit)

    # ------------------------------------ logs -----------------------------
    @app.get("/api/logs/symptoms")
    def list_symptoms(repo: Repository = Depends(repo_dep)) -> list[dict[str, Any]]:
        return repo.symptoms()

    @app.post("/api/logs/symptoms")
    def add_symptom(body: SymptomCreate, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        return repo.add_symptom(body.description, body.severity)

    @app.get("/api/logs/medications")
    def list_medications(repo: Repository = Depends(repo_dep)) -> list[dict[str, Any]]:
        return repo.medications()

    @app.post("/api/logs/medications")
    def add_medication(body: MedicationCreate, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        return repo.add_medication(body.model_dump())

    @app.get("/api/logs/sleep")
    def list_sleep(repo: Repository = Depends(repo_dep)) -> list[dict[str, Any]]:
        return repo.sleeps()

    @app.post("/api/logs/sleep")
    def add_sleep(body: SleepCreate, repo: Repository = Depends(repo_dep)) -> dict[str, Any]:
        try:
            return repo.add_sleep(body.model_dump())
        except Exception as exc:
            raise _http(exc) from exc

    return app


# Module-level ASGI app for `uvicorn brainloop.api.app:app`.
app = create_app()
