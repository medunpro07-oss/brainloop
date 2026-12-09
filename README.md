# BrainLoop v1.0.0

![BrainLoop wordmark](frontend/public/brand/wordmark.svg)

A local, human-in-the-loop EEG seizure-**detection** research prototype: offline
recorded replay → candidate events → patient/clinician feedback → gated
personalization judged on untouched future data. Inspired by Goldblum et al.,
*Nature Medicine* (2026), DOI [10.1038/s41591-026-04680-4](https://doi.org/10.1038/s41591-026-04680-4).

> **Research use only — not a medical device.** Never use BrainLoop for diagnosis,
> treatment, emergency response, seizure forecasting, implanted-device control, live
> patient monitoring, or monitoring unsuspecting people. Scores are uncalibrated.
> Synthetic results validate software only. See `LIMITATIONS.md`.

![BrainLoop Overview with the recorded EEG feedback workflow and live research inventory](docs/screenshots/overview-desktop.png)

- **EEG monitoring** renders recorded signal samples in µV, with a dedicated channel gutter and synchronized classifier scores during replay. Amber shading marks candidate intervals. [Replay screenshot](docs/screenshots/monitoring-replay-desktop.png)
- **Adaptive intelligence** compares each personalized version to its parent on a primary recording. The CHB-MIT candidate remains inactive after false alarms rose from 8 to 13 per hour. [Evaluation screenshot](docs/screenshots/adaptive-desktop.png)
- **Design and verification** cover all six workspaces. [Design system](DESIGN_SYSTEM.md) · [Before and after](DESIGN_REVIEW.md) · [Test report](TEST_REPORT.md)
- **The Field Guide** covers installation, every workspace, provider configuration, custom model development, reproducibility and offline RL research. Open **Guide** in the app or read [the Markdown edition](docs/FIELD_GUIDE.md). The browser edition supports printing and saving as PDF.

## The loop

1. **Seed/train** — deterministic synthetic subjects train a classical baseline
   (features → training-only scaling → logistic regression).
2. **Replay** — finished recordings stream as waveform + score frames (WebSocket
   or REST); candidate events persist exactly once.
3. **Review** — patient/clinician `yes/no/uncertain` weak labels (clinician
   authoritative; uncertain excluded from training).
4. **Adapt** — a personalized candidate trains on earlier same-subject data only;
   partition validation rejects leaky experiments *before* training.
5. **Evaluate/promote** — candidate vs parent on the identical untouched
   recording; manual promotion only if the predeclared gate passes. Rollback anytime.
6. **Ask** — BrainChat answers from typed, grounded tools only, with conservative
   safety routing. Deterministic and local by default; no LLM key needed.

Real-data evidence (7 CHB-MIT subjects, validation-locked test) is reported
honestly, including poor precision/false-alarm results: `MODEL_CARD.md`.

## Installation (fresh clone, Windows)

Prerequisites: Python 3.11+ (3.12 recommended), Node.js 20+, Git.

```powershell
# From the repository root or extracted release folder
.\scripts\setup.ps1
.\scripts\start.ps1
```

Open [the local BrainLoop app](http://127.0.0.1:3000). Setup installs dependencies, builds the frontend and seeds the local synthetic demo. The API listens on port 8000.

For a manual installation, run these commands from the repository root.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt   # note: sqlalchemy pinned <2.1 (see below)
Push-Location frontend
npm.cmd ci
npm.cmd run build
Pop-Location
$env:PYTHONPATH = "backend"
.\.venv\Scripts\python.exe -m brainloop.cli seed-demo
.\.venv\Scripts\python.exe -m uvicorn brainloop.api.app:app --host 127.0.0.1 --port 8000
```

Start the frontend from a second PowerShell session at the repository root.

```powershell
Set-Location frontend
npm.cmd run start -- --port 3000 --hostname 127.0.0.1
```

> Host note: on machines with Windows Application Control, SQLAlchemy 2.1's
> Cython modules (and the venv `pip.exe` shim) are blocked — hence the
> `sqlalchemy>=2.0,<2.1` pin and `python -m pip`. Details in `TEST_REPORT.md`.

Configuration via `.env` (see `.env.example`): database/data/artifact paths, CORS,
optional NIM settings (**off by default**; the demo needs no API key or network).

## Guided demonstration

From Overview, choose **Guided demo** and **Seed demo**. In Monitoring, start and pause replay. Use Event Review to inspect the same candidate intervals and add feedback. Adaptive Intelligence shows the primary gate and the version’s parent. A fresh synthetic database can create a candidate through **Train and evaluate**. A database with a saved candidate can demonstrate the gate and rollback using that version. Ask BrainChat about unreviewed events and record a synthetic journal entry. [Presenter walkthrough](DEMO_GUIDE.md)

## Architecture

```
backend/brainloop/
  eeg/         types, offline preprocessing, features, EDF/CSV/CHB-MIT io,
               synthetic generator, selective CHB-MIT acquisition
  modeling/    baseline (LR/RF/HistGB, versioned artifacts), events (incremental
               streaming tracker ≡ batch), metrics (tolerant + strict + duplicate/
               emission diagnostics), validation (partitions + promotion gate), adaptation
  persistence/ SQLAlchemy models + typed Repository (only DB access path)
  services/    replay (REST+WS), demo seeding/feedback, BrainChat (tools + safety)
  api/         FastAPI: /health, /api/{stats,recordings,models,events,evaluations,
               replay,adaptation,demo,chat,logs,activity}, WS /ws/replay/{id}
  cli.py       `brainloop` console script (seed-demo, replay, train-personalized,
               promotion-gate, promote, serve, …)
frontend/      Next.js 15 + React 19 + TypeScript, local Geist and native CSS,
               six workspaces (Overview, Monitoring, Event Review, Adaptive,
               BrainChat, Patient Logs), desktop + mobile layouts
tests/         67 pytest tests (pipeline, events/metrics, modeling, API, audit regressions)
scripts/       setup.ps1 (fresh install), start.ps1 (run), chb_expanded_experiment.py,
               register_chbmit_expanded.py
docs/screenshots/  verified desktop/mobile captures of all six workspaces
```

## Real EEG data & reproducing the study

The synthetic demo needs no downloads. For real CHB-MIT data (ODC-By 1.0,
DOI 10.13026/C2K01R), selectively acquire the 15 recordings used in the study:

```powershell
$env:PYTHONPATH = "backend"
.\.venv\Scripts\python.exe -c "from brainloop.eeg.dataset import acquire_chbmit_subset; print(acquire_chbmit_subset('data/real/chbmit'))"
.\.venv\Scripts\python.exe scripts\chb_expanded_experiment.py     # ~20 min; writes artifacts/chbmit_expanded.json
.\.venv\Scripts\python.exe scripts\register_chbmit_expanded.py    # registers recordings/models/evaluations in the app DB
```

Split, locking protocol, and metrics definitions: `SCIENTIFIC_METHODS.md`.
File-level provenance (recording, seizures, role, checksums):
`DATASET_MANIFEST.md`. No Pioneer code is used (restrictive license — see
`MISSION.md`); third-party attribution: `THIRD_PARTY_NOTICES.md`.

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest -q    # 67 passed at v1.0 release
Set-Location frontend
.\node_modules\.bin\tsc.cmd --noEmit --incremental false
npm.cmd run build
```

## Documentation index

[Field Guide](docs/FIELD_GUIDE.md) · [Contributing](CONTRIBUTING.md) · [Citation](CITATION.cff)

`DEMO_GUIDE.md` (presenter script) · `HACKATHON_PITCH.md` · `SCIENTIFIC_METHODS.md` ·
`MODEL_CARD.md` · `DATASET_MANIFEST.md` · `LIMITATIONS.md` · `AUDIT_RESOLUTION.md`
(BL-001…BL-010) · `TEST_REPORT.md` (executed evidence) · `PROGRESS.md` · `MISSION.md`

**License:** none selected yet — all rights reserved; do not redistribute without
permission. See `THIRD_PARTY_NOTICES.md`.
