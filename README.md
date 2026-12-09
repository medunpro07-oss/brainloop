# BrainLoop v1.0 — Operation CORTEX FINAL (hackathon release)

A local, human-in-the-loop EEG seizure-**detection** research prototype inspired by
Goldblum et al., *Nature Medicine* (2026), DOI [10.1038/s41591-026-04680-4](https://doi.org/10.1038/s41591-026-04680-4).
v1.0 adds the independent-audit remediation (BL-001…BL-010, see `AUDIT_RESOLUTION.md`),
an expanded real-data CHB-MIT study (7 subjects, validation-locked final test), and a
predeclared promotion gate. Start with `DEMO_GUIDE.md`; scientific definitions live in
`SCIENTIFIC_METHODS.md`, model evidence in `MODEL_CARD.md`.

> **Research only — not a medical device.** BrainLoop must never be used for diagnosis,
> treatment, emergency response, seizure forecasting, implanted-device control, live
> patient monitoring, or monitoring unsuspecting people. Classifier scores are
> uncalibrated and are not clinical probabilities. Synthetic results validate software
> only; they are not physiological or clinical evidence. See `MISSION.md` for the full
> scientific/safety record.

## What it does (one vertical slice)

1. **Deterministic synthetic EEG** (visibly labeled) from synthetic subjects A/B trains a
   classical baseline: filtered 2 s windows → time/spectral features → training-only
   scaling → class-weighted logistic regression.
2. **Accelerated offline replay** of the demo patient's adaptation recording streams
   waveforms + per-window scores (WebSocket) or runs synchronously (REST). Documented
   zero-phase filtering is used because this is recorded replay, **not** live monitoring.
3. Score runs become **candidate events** (threshold + minimum duration + merge gap),
   persisted exactly once per (recording, model, interval).
4. **Human feedback**: patient/clinician `yes` / `no` / `uncertain`. Only yes/no are weak
   training labels (patient weight 0.35, clinician 1.0); uncertain/unanswered are excluded.
5. **Adaptation**: a personalized candidate retrains from representative baseline windows +
   weighted feedback windows from *earlier* recordings of the *same subject* only, then is
   compared with the baseline on the **identical untouched future** recording. Partition
   validation (BL-001) rejects leaky experiments before training; promotion requires the
   predeclared BL-005 gate (no sensitivity degradation, no added false alarms on the
   predeclared primary recording). Baseline artifacts are always retained for rollback.
   Note: the real-data chb02 candidate **fails** this gate and is intentionally not promoted.
6. **BrainChat**: read-only, retrieval-first Q&A over stored data via typed tools, with
   safety routing that refuses/redirects emergency, self-harm, live-monitoring,
   and diagnosis/treatment/medication/forecasting questions (no geographic emergency-number
   assumptions). The deterministic local responder is the release default; an optional
   NIM-compatible rephraser is explicit opt-in, never receives raw user questions, and its
   output must pass numeric-grounding validation or the deterministic answer stands (BL-010).

Real CHB-MIT recordings acquired locally (selective download, SHA-256 verified) are also
registered and labeled as real research data — see `TEST_REPORT.md` for the
subject-independent baseline experiment and its (poor, honest) metrics.

## Quick start (Windows / PowerShell)

```powershell
# Backend (Python 3.11+; a venv with dependencies is expected at .venv\)
$env:PYTHONPATH = "backend"
.\.venv\Scripts\python.exe -m brainloop.cli seed-demo     # synthetic recordings + baseline + replay
.\.venv\Scripts\python.exe -m brainloop.cli status

# API  (auto-seeds the synthetic demo on first startup if the DB is empty)
.\.venv\Scripts\python.exe -m uvicorn brainloop.api.app:app --host 127.0.0.1 --port 8000
#   equivalently:  .\.venv\Scripts\python.exe -m brainloop.cli serve

# Frontend (Node 24)
cd frontend
npm install
npm run build
npm start -- --port 3000 --hostname 127.0.0.1
#   open http://127.0.0.1:3000
```

Or run both servers with `scripts/start.ps1`. Configuration is via `.env`
(see `.env.example`): database URL, data/artifact dirs, CORS origins, optional
`BRAINLOOP_NIM_*` keys (kept server-side only; never put secrets in the repo).

### Guided demo (UI)

Overview tab → **Seed demo** → **Monitoring** (Play replay) → **Event review**
(label events, or use “simulate patient feedback”) → **Adaptive model**
(train candidate & evaluate → promote manually) → ask **BrainChat** how it performed.

### CLI

```
brainloop init-db | seed-demo | train-baseline | status
brainloop replay <recording_id> [--model-id ID]
brainloop demo-feedback [--recording-id ID]        # synthetic recordings only
brainloop train-personalized [--baseline-id ID] [--evaluation-recording-id ID] [--evaluation-kind KIND]
brainloop promotion-gate <model_id>                # BL-005 gate report (no side effects)
brainloop promote <model_id> [--reason TEXT]       # personalized models must pass the gate
brainloop serve [--host H] [--port P]
```

Real-data reproduction: `scripts/chb_expanded_experiment.py` (expanded CHB-MIT study;
needs EDFs under `data/real/chbmit`, see `DATASET_MANIFEST.md`), then
`scripts/register_chbmit_expanded.py` to register recordings/models/evaluations in the DB.

## Architecture

```
backend/brainloop/
  eeg/          types, preprocessing (offline zero-phase), features, EDF/CSV/CHB-MIT io,
                synthetic generator, selective CHB-MIT acquisition (dataset.py)
  modeling/     baseline (versioned joblib artifacts; LR/RF/HistGB), events (incremental
                streaming tracker ≡ batch), metrics (tolerant + strict + duplicate/emission
                diagnostics), validation (BL-001 partitions + BL-005 gate), adaptation
  persistence/  SQLAlchemy models + typed Repository (the only DB access path)
  services/     replay (REST + WS shared path), demo seeding/feedback, chat (tools + safety)
  api/          FastAPI app: /health, /api/{stats,recordings,models,events,evaluations,
                replay,adaptation,demo,chat,logs,activity}, WS /ws/replay/{id}
  cli.py        `brainloop` console script
frontend/       Next.js 15 + React 19 + TypeScript + Tailwind (single-page workspaces:
                Overview, Monitoring, Event Review, Adaptive, BrainChat, Patient logs)
tests/          pytest: EEG pipeline, events/metrics, modeling, persistence/API/adaptation, chat
data/, artifacts/  local runtime state (git-ignored; DB, caches, model artifacts, verified CHB-MIT subset)
```

Leakage controls: subject-grouped baseline training, training-only scaler/subsample,
chronological adaptation strictly before evaluation, evaluation recordings excluded from
adaptation, immutable versioned artifacts, no auto-promotion.

## Data

- **Synthetic** (`data/synthetic/*.npz`, generated deterministically, seed in config):
  generator annotations are metadata, never clinical evidence.
- **CHB-MIT v1.0.0** (ODC-By 1.0, DOI 10.13026/C2K01R): selective subset only
  (`brainloop.eeg.dataset.acquire_chbmit_subset`), SHA-256 manifest in
  `data/real/chbmit/manifest.json`. No Pioneer repository code is used (its current
  license is restrictive despite the article's GPLv3 statement — see `MISSION.md`).

## Tests

```powershell
$env:PYTHONPATH = "backend"   # not needed when run via pyproject pytest config
.\.venv\Scripts\python.exe -m pytest -q
cd frontend; npm run build
```

See `TEST_REPORT.md` for the recorded v1.0 evidence, `AUDIT_RESOLUTION.md` for the
BL-001…BL-010 remediation map, and `PROGRESS.md` for project status. Other release docs:
`SCIENTIFIC_METHODS.md`, `MODEL_CARD.md`, `DATASET_MANIFEST.md`, `LIMITATIONS.md`,
`DEMO_GUIDE.md`, `HACKATHON_PITCH.md`.
