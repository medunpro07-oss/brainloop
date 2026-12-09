# TEST_REPORT.md — BrainLoop v1.0 verification evidence (Operation CORTEX FINAL)

Executed 2026-12-09/10 on this workspace (Windows 11, Python 3.14.3 venv,
Node 24.14.0, no GPU). Every claim below names the command that produced it.
v0.1 evidence (SYNAPSE) is preserved in git history (`a5c0a6d`) and summarized
where still relevant; the v0.1 CHB-MIT 4-recording experiment remains in
`artifacts/chbmit_baseline.json` unchanged.

**GO/NO-GO: GO for hackathon demonstration. NO-GO for any clinical use**
(research prototype; see `LIMITATIONS.md`). Real-data performance is poor and
is reported as measured.

## 1. Test suites

Baseline at CORTEX start (v0.1 checkpoint `a5c0a6d`): **29 passed**.

Final: `.venv\Scripts\python.exe -m pytest -q` → **67 passed** (2 upstream
deprecation warnings only). New in `tests/test_audit.py` (BL-001/003/004/005/
006/009/010, 33 tests incl. parametrized safety phrasing), `tests/test_events.py`
(+3: audit reproduction, randomized batch/stream equivalence, sparse-window and
duplicate/emission diagnostics), `tests/test_modeling.py` (+ strict-metric keys,
BL-007 attribution basis for LR/RF/HistGB). BL-002 additionally verified during
development on 2,000 randomized trials (0 mismatches) beyond the 250 seeded
trials in the suite; the exact audit reproduction (batch 0–10 s; old stream
0–4 s + 0–10 s) now yields a single streamed event 0–10 s.

## 2. Audit reproductions (BL-001…BL-010)

All ten defects were reproduced or verified by construction before fixing;
resolutions and regression tests are mapped in `AUDIT_RESOLUTION.md`.
Highlights executed end-to-end:

- **BL-001:** audit scenario (seed → replay train_a/b → annotate → evaluate on
  `synthetic_train_b`) now returns HTTP 400 "baseline training recording" and
  creates no candidate.
- **BL-005:** synthetic candidate gate passes (sens. 1.000→1.000, FA/h 0→0) and
  promotes manually; inferior probe candidate rejected; favourable-secondary
  gate-shopping probe rejected on the primary recording; real CHB-MIT
  personalized candidate rejected (FA/h 8→13 on chb02_16+) and remains
  `candidate` in the DB (verified via CLI `promotion-gate` + failed promote).
- **BL-009:** 24 concurrent `create_or_get_event` calls → exactly 1 created.
- **BL-006:** cache signature changes with content/annotations/config;
  tampered cache entry recomputes.
- **BL-003/010:** 17 safety cases routed as expected (incl. both audit
  sentences; no "911" text anywhere); NIM payload contains no raw user
  question, invented numbers and injection strings fail grounding, NIM off
  by default even with a key present (no network call made in tests).

## 3. Clean-restart synthetic demonstration

After deleting DB, synthetic caches, and synthetic model artifacts:

```
brainloop seed-demo        # baseline created (328 windows, 71 pos), adaptation replay 179 frames / 5 events
brainloop demo-feedback    # 5 demonstration_patient labels (3 yes / 2 no), weight 0.35
brainloop train-personalized
brainloop promotion-gate personalized-synthetic-demo-v1   # passed=true, primary synthetic_demo_evaluation
brainloop promote personalized-synthetic-demo-v1          # active; baseline archived
```

Untouched evaluation (identical data, tolerant + strict both 1.000/1.000,
FA/h 0): baseline window sens. 0.903 / AUPRC 0.998; personalized 0.935 /
0.993 — exactly the audit's independently reproduced numbers. Full JSON:
`artifacts/demo_seed.json`, `artifacts/demo_train.json` (now incl. strict_*,
duplicate, emission-latency fields).

## 4. Expanded real-data study (CHB-MIT, 7 subjects / 15 recordings)

Acquisition: selective PhysioNet download, all 15 EDFs SHA-256 verified
(`artifacts/chbmit_manifest.json`); one transient HTTP 502 was retried
successfully. Channel resolution: all 256 Hz, common 18 bipolar channels
resolve in every file. Experiment (`scripts/chb_expanded_experiment.py`,
~20 min wall time; evidence `artifacts/chbmit_expanded.json`):

- Validation-only comparison (pooled event F1): LR 0.333 > RF 0.222 > HistGB
  0.200, all at threshold-grid edge 0.35 / min-duration 16 s / merge 10 s.
  LR selected on validation; config locked.
- Final test (selected model, once): event sensitivity 1.000 (tolerant and
  strict) on chb02_16/16+/19 with precision 0.11–0.20 and FA/h 6–15 across
  test recordings (incl. seizure-free chb02_01 6.0/h, chb10_01 6.5/h);
  AUPRC 0.817 / 0.453 / 0.018 respectively. Full per-recording table in
  `MODEL_CARD.md`.
- Personalization (chb02_16 → chb02_16+, simulated annotation feedback):
  FA/h 8→13 primary (gate FAILED, not promoted); secondary chb02_19 FA/h
  11→5. Retained as a negative primary result.
- Quality-flag subsample: flagged fractions 0.003–0.989 by recording —
  session-dominated, documented in `SCIENTIFIC_METHODS.md`.

Models/evaluations registered in the app DB via
`scripts/register_chbmit_expanded.py` (family `chbmit-exp`); promotion gate
for the personalized candidate verified to reject with the primary-endpoint
reason.

## 5. Frontend build and browser verification

- `npm run build` after final UI edits: **passes** (Next.js 15.5.29).
- Production servers + headless Chrome smoke (desktop 1280×900, mobile
  390×844): Overview renders from clean DB; Monitoring Play streams WS frames
  and persists events once (dedup on re-play); BrainChat suggested prompt
  answers with tool attribution; Adaptive gate check wired to
  `/api/models/{id}/promotion-gate`. Screenshots in `artifacts/frontend_*.png`
  (regenerated during final verification).
- API smoke: `/health`, `/api/stats`, recordings (synthetic + chbmit-exp
  labelled), models incl. gate endpoint, chat safety cases via HTTP.

## 6. Environment note (unchanged from v0.1)

Keep `sqlalchemy>=2.0,<2.1`: Windows Application Control blocks SQLAlchemy
2.1's Cython `.pyd` modules on this host (2.0.59 installed). Use
`python -m pip` (venv `pip.exe` shim is also blocked).

## 7. Not claimed

No clinical performance, no causal/prospective detection, no calibration, no
NIM live-path verification (implemented + unit-tested, off by default, never
called with a real key in this environment), no tests beyond those listed.

---

# Operation MONARCH LUXE — presentation & distribution verification (2026-12-10)

Frontend-only refinement; scientific backend logic, evaluation results, and
safety behaviour unchanged (only the API title string was corrected from
v0.1 to v1.0). Evidence:

- **Build:** `npm run build` passes (Next.js 15.5.29; `/icon.svg` route present).
- **Backend regression:** `.venv\Scripts\python.exe -m pytest -q` → **67 passed**.
- **Browser smoke (headless Chrome):** all six workspaces rendered at desktop
  (1440×900) and mobile (390×844); `scrollWidth == innerWidth` at both widths
  (no horizontal overflow; Monitoring/Adaptive/EventReview selects are
  full-width `min-w-0` on mobile). Monitoring Play streamed WebSocket frames
  with the new above-threshold shading and persisted events once; Adaptive
  showed gate **PASSED** (synthetic) and **FAILED** (real chb02 candidate,
  FA/h 8→13) side by side; BrainChat suggested-prompt round-trip answered from
  typed tools. Screenshots: `docs/screenshots/{overview,monitoring,events,
  adaptive,chat,logs}-{desktop,mobile}.png` (12 files).
- **Guided demo without any LLM key/network:** servers run fully locally;
  BrainChat deterministic path exercised in smoke (provider deterministic).
- **Fresh-clone installation test:** `git clone` of HEAD to a clean temp dir,
  then `scripts\setup.ps1` end-to-end — venv creation, pinned pip installs
  (sqlalchemy resolves to 2.0.59 per the `<2.1` pin), `npm ci` from the
  lockfile, production frontend build, and `seed-demo` (328 training windows,
  5 adaptation events) all succeeded; the clone's own pytest run then passed
  **67/67**. The first setup attempt exposed a real bug (probing missing `py`
  runtimes aborts under PowerShell 5.1 `$ErrorActionPreference=Stop`), fixed
  in `Find-Python` and re-verified from a second clean clone.
- **Repo hygiene:** dataset counting error corrected (10 reference seizures in
  10 files, 5 seizure-free — was misstated as 9/4 in two docs); emission
  latency clarified as a retrospective recording-internal difference, **not**
  measured user-notification latency (`SCIENTIFIC_METHODS.md` §5, UI copy,
  Monitoring banner); `backend/brainloop.egg-info/` and
  `frontend/next-env.d.ts` removed from tracked source and git-ignored;
  secrets/personal-data scan of tracked files found none (only the commented
  `.env.example` template); `.gitignore` covers venv, node_modules, .next,
  caches, DB, real EDFs, model artifacts, logs, egg-info, release zips.
  No project license selected (see `THIRD_PARTY_NOTICES.md`); nothing published.

---

# Operation ECLIPSE — 9 December 2026

## Baseline and final checks

- Local checkpoint `checkpoint/eclipse-monarch` resolves to `0012420`. Original production build, standalone TypeScript check and complete backend regression suite passed. The baseline run reported **67 passing tests**. Each original workspace was captured and inspected in Chrome.
- Final production build passed with Next.js 15.5.29 and the standalone TypeScript check passed. The repository has no separate frontend test suite.
- The protected backend suite passed **67 tests** again on the final isolated run. Pytest reported two existing dependency deprecation warnings and one asyncio fixture-scope warning at startup.
- Chromium rendered Overview, Monitoring, Event Review, Adaptive Intelligence, BrainChat and Patient Logs at 1920 × 1080, 1440 × 900, 1280 × 800, 768 × 900, 390 × 844 and 360 × 800. The document width fit the viewport at all 36 combinations. Mobile used touch viewport emulation. Keyboard tab focus and reduced-motion CSS were exercised in Chrome.
- Repeated screenshot inspection drove two correction passes. [Design review and screenshot pairs](DESIGN_REVIEW.md)
- A fresh local clone of source commit `4432e45` completed `scripts/setup.ps1` with a new Python environment, lockfile install, production build and seed using an existing synthetic baseline. Seed reported `created: false` and replayed 179 windows with five candidates. The final two workspace copy changes were production-built and browser-tested in the release checkout. Fresh setup reported inherited npm advisories for Next.js (moderate) and transitive PostCSS (high). The frontend dependency manifest and lockfile match the baseline.

## Browser interaction evidence

- **Overview and replay.** Guided seed completed using existing model versions. Real and synthetic recording selection loaded actual waveform data, including 18 channels for CHB-MIT. Synthetic WebSocket replay paused and resumed at the same displayed position, ran to completion, retained candidate IDs on a repeat replay, and reset to the raw preview. The REST batch replay completed. The browser recovered from a blocked waveform fetch and from a genuinely offline WebSocket attempt after the Chrome connection was restored. A URL-blocking probe alone did not intercept WebSockets, so the recovery was verified with Chromium in offline mode.
- **Event Review.** Both annotation roles persisted through the API. The clinician label took precedence. Synthetic demonstration feedback and review history remained available.
- **Adaptive Intelligence.** Real CHB-MIT gate failed for primary recording `chb02_16+` at **8 → 13 false alarms/hour**. The saved synthetic candidate passed, was manually promoted, rolled back to the baseline, and the previously active version was restored in the isolated database. The existing backend regression `test_demo_feedback_then_train_evaluate_promote` exercised candidate training and promotion in its test fixture. The browser walkthrough used saved models under the founder’s restriction on new training.
- **BrainChat.** The app returned a deterministic local answer with typed source attribution. The existing medication-advice refusal and emergency router were exercised without an external LLM.
- **Journal.** Symptom, medication and sleep entries persisted. Invalid sleep timing preserved the form values and was corrected and saved in the same dialog.

## Scientific integrity

The 47 baseline file hashes in [the protected inventory](docs/protected-scientific-files.sha256) matched at final verification in this workspace. The protected Git tree also matches the checkpoint. It includes backend code, tests, registration and experiment scripts, tracked evaluation artifacts and the scientific reports. The manifest hashes the Windows worktree files. Git archives retain canonical Git line endings.

One pre-existing regression path obtains its artifact directory from global settings. The initial baseline test run was started before the ignored model binaries were copied. A later unisolated test run overwrote the ignored `artifacts/models/personalized-synthetic-demo-v1.joblib`. The earliest captured bytes were restored and verified, and the final suite used separate artifact, data and database paths. The exact bytes of this ignored synthetic model before the first baseline test remain unverified. The tracked scientific evidence and real-data model copies matched their baselines. Application interaction checks used a separate SQLite snapshot.

ECLIPSE is a local research-interface release. Founder aesthetic acceptance remains pending.

---

# Operation LEGACY — v1.0.0 handoff

- Backend regression with isolated SQLite, data and artifact paths completed with **67 passing tests**. The scientific checkpoint still matches all 47 protected Git blobs. The ECLIPSE synthetic binary attestation caveat remains recorded above.
- Frontend version in its package manifest is 0.1.0. The product and Python package release version is 1.0.0. The Next.js 15.5.29 production build and standalone TypeScript verification passed on Node.js 24.14.0.
- Chromium opened the Guide through app navigation at 1440, 390 and 360 px without horizontal overflow. Chapter anchors, embedded images and linked local resources resolved. Print styles were exercised and desktop and mobile screenshots were captured.
- The guided local test used the existing synthetic baseline, exercised WebSocket replay and inspected both recorded gate outcomes. A BrainChat round-trip returned a deterministic answer with local tool sources. No live provider was invoked.
- Repository history was checked for common credential formats, machine-specific paths and prohibited data or runtime file classes. Repository screenshots show synthetic entries or existing research aggregates. The release archive excludes local EEG, model bundles, credentials, SQLite journals, environments and build output.
- The install audit retains one moderate Next.js advisory and one high transitive PostCSS advisory. The private source release is an offline research handoff. The current policy and limitations are in [the Field Guide](docs/FIELD_GUIDE.md) and [LIMITATIONS.md](LIMITATIONS.md).
