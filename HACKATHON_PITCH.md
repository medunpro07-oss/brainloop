# HACKATHON_PITCH.md — BrainLoop v1.0

## The problem

Seizure-detection research iterates on *models*; the human loop around them —
how candidate detections are reviewed, labelled, and safely turned into a
personalized model without leaking evaluation data — is usually ad hoc,
unaudited, and impossible to demo end-to-end. An independent audit of our
v0.1 prototype found exactly the failures that matter: evaluation leakage,
streaming/batch event divergence, unsafe chat routing, cross-patient
feedback contamination, and promotion on "an evaluation exists".

## What BrainLoop is

A local, offline, human-in-the-loop EEG detection-**replay** research
prototype (FastAPI + SQLite + Next.js) that makes the whole loop explicit:

**Record → Detect → Review → Adapt → Evaluate untouched → Promote by gate**

- Classical, interpretable detectors (logistic regression / random forest /
  gradient boosting) over spectral/time features — no black box required.
- Patient/clinician yes/no/uncertain feedback as weighted weak supervision,
  with clinician labels authoritative and uncertain labels excluded.
- Centralized partition validation that *rejects* leaky experiments before
  training (the audit reproduction now returns HTTP 400, no artifact written).
- A streaming event tracker proven equivalent to batch aggregation
  (2,000 randomized trials), stable event identities, exactly-once persistence.
- A predeclared promotion gate: no sensitivity degradation, no added false
  alarms, judged on the **predeclared primary** untouched recording.
- BrainChat that answers only from typed, grounded tools — and refuses
  emergency/medication/diagnosis/forecasting/live-monitoring requests
  conservatively, deterministically, and offline by default.

## Show, don't tell (demo arc)

1. Seed synthetic subjects → baseline trains subject-independently.
2. Replay streams waveforms/scores; candidate events persist live.
3. Label events as patient/clinician; simulate the rest of the demo labels.
4. Train a personalized candidate; compare on identical untouched data;
   gate passes → promote (rollback always available).
5. Try to cheat: evaluate on a training recording → rejected. Ask chat for
   medication advice or during a described emergency → safely refused.
6. Switch to real CHB-MIT EEG (7 subjects, SHA-256-verified selective
   download): validation-selected model, locked-threshold final test —
   sensitivity 1.000 at 6–15 false alarms/hour — and a personalized candidate
   the gate **refuses** (FA/h 8→13). We kept the failure on screen.

## Honest results

- Synthetic: end-to-end loop reproduces audit numbers exactly (baseline
  window sens. 0.903 / AUPRC 0.998 → personalized 0.935 / 0.993; events
  1.000/1.000 tolerant and strict). Software validation only.
- Real EEG: cross-subject detection is **not clinically usable** in this
  form (precision 0.11–0.20 on seizure test recordings). That is the finding,
  published in `MODEL_CARD.md`/`SCIENTIFIC_METHODS.md`, not hidden.
- All 10 audit defects (BL-001…BL-010) resolved with regression tests;
  67 tests passing; clean-restart demo and browser smoke verified.

## Why this wins on trust

Every number in the UI traces to a stored evaluation record with its
matching rules, tolerances, and partition evidence. Every promotion is
manual, gated, and reversible. Every "no" from the system (rejected
experiment, refused promotion, refused medical question) explains itself.
For a hackathon jury, the differentiator isn't a bigger model — it's a
detection loop that can be *audited live*, including when it fails.

## Roadmap past the hackathon

More subjects/sites with prospective (causal) evaluation; clinician-labelled
feedback studies; calibration with reliability reporting; wearable-streaming
replay mode explicitly separated from offline analysis. None of that is
claimed in v1.0.

**Research use only. Not a medical device. No live monitoring. No clinical deployment.**
