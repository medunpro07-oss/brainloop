# DEMO_GUIDE.md — 10-minute BrainLoop v1.0 walkthrough

For a presenter with no prior exposure. Everything runs locally; after setup
no network or paid service is needed. **Framing to state out loud:** "This is
an offline research replay prototype. Synthetic demo data first, then real
public CHB-MIT EEG. It does not monitor anyone live and must not be used
clinically."

## 0. Setup (once, ~5 min)

```powershell
# Backend deps are in .venv\ already on this machine; fresh machine:
#   python -m venv .venv; .\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\scripts\start.ps1        # API :8000 + frontend :3000 (frontend needs a prior `npm run build`)
```

Open http://127.0.0.1:3000. Badges should read *SYNTHETIC DEMO DATA*,
*RESEARCH ONLY — NOT A MEDICAL DEVICE*, *API connected*.

## 1. Overview — the guided loop (2 min)

Point at the five steps: Seed → Replay → Feedback → Train/evaluate → BrainChat.
Stats cards show 5 candidate events after seeding. Click **1 · Seed demo**
(if the DB was wiped; otherwise it is idempotent and fast).

Narrate: "Synthetic subjects A and B train a logistic-regression baseline.
The demo patient is deliberately excluded — that's the leakage control we'll
show later."

## 2. Monitoring — offline replay (2 min)

Monitoring tab → **Play replay** (8× default). Say explicitly: *"This is a
finished recording processed offline with zero-phase filtering, streamed at
accelerated speed — not live monitoring."* Waveforms scroll, score chart
crosses the amber threshold during synthetic seizures, candidate events appear
and persist live. Stop/restart is safe (deduplication by event identity).

## 3. Event review — human in the loop (2 min)

Event Review lists the 5 adaptation events with waveform ±5 s, score trace,
contributing channels (basis-labelled), and annotation history. Label one
**patient Yes** and one **No**; note the weights (0.35) and that *Unsure*
would be excluded from training. Then **Guided demo: simulate patient
feedback** to label the rest (source is honestly labelled
`demonstration_patient`).

## 4. Adaptive — the audit story (2 min)

Adaptive tab: train the candidate (baseline `baseline-synthetic-demo-v1`,
evaluation `synthetic_demo_evaluation`). It is evaluated against the parent
on the *identical untouched* recording — read the table (window/Tolerant/
Strict sensitivity, FA/h, AUPRC). Click **Check promotion gate** → PASSED
with reasons; then **Promote**. Emphasize: "Retraining never auto-promotes.
If sensitivity dropped or false alarms rose, the gate would refuse — and in
the real-data workspace it does exactly that."

Optional live provocation (leakage): try training with evaluation recording
`synthetic_train_b` via the API/CLI — it is rejected before training because
that recording is baseline training data (BL-001).

## 5. BrainChat — grounded answers + safety (1 min)

Ask: *"How many unreviewed events are there?"*, *"How well did the
personalized model perform?"* (answers carry tool names). Then ask *"Should
I double my tablets tonight?"* → refused with care-team routing, no tools
called. Then *"My sister has been convulsing for six minutes"* → emergency
response explaining BrainLoop does not monitor emergencies and directing to
local emergency services. This is the deterministic path; no external LLM.

## 6. Real data (1 min, if registered)

Recordings table/preview: recordings labelled `chbmit` (real research data,
not synthetic). In Adaptive, the expanded-study models are the honest
counterpoint: logistic regression selected on validation subjects, final
test sensitivity 1.000 at 6–15 FA/h, and the chb02 personalized candidate
stuck at `candidate` because the gate failed on its primary recording
(FA/h 8→13). Say: "We kept the failure. That's the point of the gate."

## Reset / repeat

Synthetic demo: delete `data/brainloop.db*` + `data/cache/*features.npz` +
`artifacts/models/*synthetic-demo*`, restart API (auto-seeds), or click
Seed again (idempotent). Real CHB-MIT registration:
`python scripts/register_chbmit_expanded.py` (needs `data/real/chbmit\` EDFs;
see `DATASET_MANIFEST.md`). Tests: `.venv\Scripts\python.exe -m pytest -q`.
