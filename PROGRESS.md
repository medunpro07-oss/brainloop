# PROGRESS.md

Last updated: 2026-12-09

## Current status

BrainLoop v0.1 is **complete as a local research prototype** (Phases I–V of
`MISSION.md` executed and verified — see `TEST_REPORT.md` for evidence). No
clinical claim is made anywhere; synthetic demo data is visibly labeled.

## Completed

- [x] Reconnaissance, paper/Pioneer licensing analysis, CHB-MIT verification (`MISSION.md`, 2026-12-05).
- [x] Scientific core (Kimi, 2026-12-05): EEG types/IO (EDF/CSV/CHB-MIT summaries), offline
      preprocessing + quality flags, sliding-window features, deterministic synthetic generator,
      selective SHA-256-verified CHB-MIT acquisition, baseline/event/metrics/adaptation modeling,
      SQLAlchemy persistence + repository.
- [x] Fixed latent environment blocker: SQLAlchemy 2.1.10 Cython modules are blocked by Windows
      Application Control on this host → pinned `sqlalchemy>=2.0,<2.1` (2.0.59 installed; use
      `python -m pip`, the venv `pip.exe` shim is also blocked).
- [x] Fixed genuine-data bug: CHB-MIT EDFs expose `T8-P8` only as `T8-P8-0/-1`; added
      `resolve_channel_names` in `eeg/io.py` + unit test.
- [x] Services: demo seeding + demonstration feedback (`services/demo.py`), shared REST/WebSocket
      replay with exactly-once event persistence (`services/replay.py`), BrainChat with typed
      read-only tools + safety routing + optional NIM rephrasing (`services/chat.py`).
- [x] FastAPI app (`/health`, stats/recordings/models/events/evaluations/replay/adaptation/
      demo/chat/logs/activity, WS replay) and `brainloop` CLI (`cli.py`).
- [x] Next.js frontend: Overview (guided demo), Monitoring (WS waveform/score replay),
      Event Review (patient/clinician feedback), Adaptive (train/evaluate/promote/rollback),
      BrainChat, Patient logs. Production build passes; headless-Chrome desktop+mobile smoke
      passed (mobile overflow found and fixed).
- [x] Clean-restart demo executed end-to-end with measured metrics (synthetic: baseline vs
      personalized on untouched `synthetic_demo_evaluation`; candidate promoted manually).
- [x] Real CHB-MIT subset acquired + verified (4 EDFs), subject-independent baseline run
      (train chb01 → evaluate chb02; poor cross-subject metrics recorded honestly in
      `artifacts/chbmit_baseline.json`), recordings + `chbmit-baseline-v1` registered in DB.
- [x] Docs: `README.md`, `TEST_REPORT.md`, this file. Tests: **29 passed**.

## Known limitations / next steps (not blockers for v0.1 scope)

- Real-data evidence is 2 subjects / 2 seizures — a pipeline smoke test, not a benchmark.
  Larger subject-independent CHB-MIT evaluation would need the full selective-download +
  feature-extraction time budget (~0.35 MB/s observed download speed).
- Optional NIM path is implemented but untested without an API key.
- No git repository exists in the workspace; consider `git init` + first commit.
- `scripts/start.ps1` starts backend + frontend for convenience.

## Resume notes for the next engineering agent

- Read `MISSION.md` first. Do not copy Pioneer repository code (restrictive license).
- Keep synthetic and real data visibly distinct; never present synthetic metrics as clinical.
- Keep `sqlalchemy<2.1` pin on this host (Application Control blocks 2.1's `.pyd` files).
- Feature caches live in `data/cache\`, artifacts in `artifacts\models\`, DB at
  `data\brainloop.db` — all git-ignored runtime state; deleting them + `seed-demo` resets the demo.
- Update this file after each verified milestone with commands used and exact results
  (see `TEST_REPORT.md` format).
