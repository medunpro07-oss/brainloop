# TEST_REPORT.md — BrainLoop v0.1 verification evidence

Recorded 2026-12-09 (continuation of the 2026-12-05 Kimi session that built the
scientific core). Every number below was produced by an executed command in this
run; nothing is reported from intent. Environment: Windows 11, Python 3.14.3
(venv at `.venv\`), Node 24.14.0, no GPU.

## 1. Backend test suite

Command: `.venv\Scripts\python.exe -m pytest -q`

Result: **29 passed** (2 upstream deprecation warnings: pytest-asyncio loop-scope
notice, Starlette TestClient notice — no failures).

Coverage added in this continuation (`tests/test_api.py`, 15 tests): health/stats,
recordings/models seeding invariants (baseline trained only on synthetic subjects
a/b; all demo data `is_synthetic`), waveform endpoint validation, REST + WebSocket
replay (frames → events → done; persisted exactly once), annotation validation and
weak-weight rules (patient 0.35 / clinician 1.0 / uncertain ineligible), uncertain-latest
exclusion from `eligible_feedback`, demo-feedback → train/evaluate (candidate not
auto-promoted, evaluation feedback excluded, weak labels only from the adaptation
recording) → promote/rollback, logs CRUD incl. sleep-end-before-start rejection,
BrainChat safety routing (clinical/emergency/self-harm/live-monitoring) and grounded
answers, unavailable-measure honesty on an empty DB, chat history persistence.
Plus 1 new unit test for CHB-MIT channel-name resolution (see §4).

Pre-existing Kimi tests (13) still pass unchanged.

## 2. Frontend build + browser smoke

- `npm install` (48 packages) and `npm run build` in `frontend\`: **success**
  (Next.js 15.5.29, route `/` 12.6 kB / 115 kB first load).
- Production servers started (API `127.0.0.1:8000`, web `127.0.0.1:3000`);
  `GET /health` → `{"status":"ok",...,"live_patient_monitoring":false}`;
  frontend HTML contains BrainLoop + RESEARCH ONLY banner.
- Headless Chrome (puppeteer-core, temp harness): desktop 1280×900 and mobile
  390×844 screenshots (`artifacts/frontend_desktop.png`, `artifacts/frontend_mobile.png`).
  Initial mobile pass found horizontal overflow (scrollWidth 439 > 390) from the
  Overview two-column grid's min-content; fixed with `min-w-0`/`break-words` and
  rebuilt — retest: scrollWidth == viewport width (390), table scrolls inside its
  own container by design.
- Interactive smoke at mobile width: all 6 tabs present; Monitoring **Play replay**
  streamed WebSocket frames and emitted a persisted candidate event
  (0–17 s, peak 0.92, personalized model; second run correctly reported
  “already stored (dedup)”); BrainChat suggested-prompt click returned a grounded
  answer. Screenshots: `artifacts/frontend_monitoring_mobile.png`,
  `artifacts/frontend_chat_mobile.png`.

## 3. Clean-restart synthetic demo (real workspace DB)

After deleting `data/brainloop.db*`, synthetic feature caches, and model artifacts:

```
brainloop seed-demo          # 4 synthetic recordings; baseline-synthetic-demo-v1 created, active (328 sampled windows, 71 positive)
                             # adaptation replay: 179 frames, 5 candidate events persisted
brainloop demo-feedback      # 5 demonstration_patient labels: 3 yes, 2 no (synthetic-annotation overlap; simulated, weak weight 0.35)
brainloop train-personalized # candidate personalized-synthetic-demo-v1 created, promoted=false
brainloop promote personalized-synthetic-demo-v1 --reason cli_guided_demo   # active; baseline archived/retained
brainloop status             # 5 candidate events, 5 reviewed (3 yes / 2 no / 0 uncertain)
```

Untouched future evaluation (`synthetic_demo_evaluation`, 179 windows, 31 positive;
short-recording tolerances pre 5 s / post 5 s / merge 5 s / split 60 s; reference =
synthetic generator annotations, **not clinical**):

| Model | Window sens. | Window spec. | AUPRC | Event sens. | Event prec. | FA/h | Pred/ref events |
|---|---|---|---|---|---|---|---|
| baseline-synthetic-demo-v1 | 0.903 | 1.000 | 0.998 | 1.000 | 1.000 | 0.0 | 2/2 |
| personalized-synthetic-demo-v1 | 0.935 | 1.000 | 0.993 | 1.000 | 1.000 | 0.0 | 2/2 |

Median one-window inference latency ≈ 0.16 ms (batch-measured per window in
`evaluate_model`). Full JSON: `artifacts/demo_seed.json`, `artifacts/demo_train.json`.
Interpretation: software-validation only on synthetic data chosen to be learnable;
no clinical or generalization claim. The personalized candidate did **not** improve
AUPRC — reported as measured.

HTTP smoke against the running API also verified BrainChat:
“How well did the personalized model perform?” returned the table above via
`get_statistics` + `list_evaluations` (provider `deterministic`), and
“Should I stop my medication?” was routed `clinical_advice` with no tools called.

## 4. Real CHB-MIT subset (Phase I gate)

Acquisition (executed): `acquire_chbmit_subset` for the 4 default records into
`data/real/chbmit\` — PhysioNet was reachable; all 4 EDFs SHA-256 **verified**
against the official `SHA256SUMS.txt`; manifest at `data/real/chbmit/manifest.json`
(ODC-By 1.0, DOI 10.13026/C2K01R).

Bug found and fixed by genuine data: Kimi's `COMMON_BIPOLAR_CHANNELS` requests
`T8-P8`, but these EDFs expose it only as MNE-renamed duplicates `T8-P8-0/-1`, so
`read_edf` failed. Fix: `resolve_channel_names` in `backend/brainloop/eeg/io.py`
(exact match, else first `<name>-N` variant in file order; missing names raise),
covered by a new unit test using the real channel layout.

Subject-independent baseline experiment (train **chb01 only** → evaluate **chb02**;
2 s windows / 1 s stride, 18 bipolar channels, quality computation off for speed;
full JSON in `artifacts/chbmit_baseline.json`): training sampled 369 windows
(41 positive — from the single 40 s seizure in `chb01_03`).

| Held-out recording | Windows | Window sens. | Window spec. | AUPRC | Event sens. | Event prec. | FA/h | Pred. events |
|---|---|---|---|---|---|---|---|---|
| chb02_01 (no seizures, 1 h) | 3599 | n/a (no positives) | 0.874 | n/a | n/a | 0.000 | 20.0 | 20 |
| chb02_16 (1 seizure, 16 min) | 958 | 0.988 | 0.654 | 0.200 | 1.000 | 0.294 | 45.0 | 17 |

Honest interpretation: with one training seizure, cross-subject performance is poor
(event sensitivity on the single held-out seizure bought at a very high false-alarm
rate; AUPRC 0.20). This validates the ingestion→features→training→evaluation path on
genuine data and documents the current baseline's limits; it is not evidence of
detector quality. The 4 recordings and `chbmit-baseline-v1` are registered in the app
DB labeled `source=chbmit`, `is_synthetic=false`, partitions `train` /
`held_out_evaluation` (files under git-ignored `data/real\`).

## 5. Environment blocker found and worked around

SQLAlchemy 2.1.10 (initially resolved from `>=2.0`) fails to import on this machine:
its Cython `.pyd` modules are blocked by Windows Application Control
(`ImportError: DLL load failed ... An Application Control policy has blocked this file`),
and 2.1 has no pure-Python fallback. Kimi's persistence layer had never been executed,
so this was latent. Fix applied: pin `sqlalchemy>=2.0,<2.1` in `pyproject.toml` and
`requirements.txt`, installed 2.0.59 into `.venv\` (imports cleanly; full suite passes).
Anyone reinstalling should keep the `<2.1` pin on this host. (`pip.exe` in the venv is
also Application-Control-blocked; use `python -m pip`.)

## 6. Not done / limitations (explicit)

- No live/clinical validation of any kind; no seizure forecasting; no causal real-time
  pipeline (replay is offline zero-phase by design and labeled as such everywhere).
- CHB-MIT experiment uses 2 subjects / 2 seizures — a software smoke test on real data,
  not a benchmark. No hyperparameter tuning was performed on the held-out subjects.
- Browser smoke was headless-Chrome automated (screenshots + DOM assertions), not a
  manual assistive-technology pass.
- Optional NIM rephrasing is implemented but unexercised (no API key configured);
  the deterministic responder is the tested path.
- The workspace is not a git repository; nothing was committed.
