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
