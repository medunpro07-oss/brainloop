# SCIENTIFIC_METHODS.md — BrainLoop v1.0

BrainLoop is a local, offline **research** prototype for EEG seizure *detection*
replay. It makes no clinical claims. This document defines exactly what was
computed, how data was partitioned, and how every reported metric is derived, so
an independent reader can reproduce or refute the results in `TEST_REPORT.md`.

## 1. Signal pipeline

- **Input units:** EEG is stored in microvolts (µV). EDF files are read with
  MNE (`read_raw_edf`, volts → µV). CHB-MIT channel names are harmonized by
  `resolve_channel_names`: exact match, else the first `<requested>-N` variant
  (MNE renames duplicate pairs such as `T8-P8` → `T8-P8-0/-1`). Missing channels
  raise an error; layouts are never silently changed.
- **Preprocessing (offline):** linear detrend, zero-phase 4th-order Butterworth
  band-pass 0.5–45 Hz (`sosfiltfilt`), 60 Hz notch only when inside the passband
  (otherwise reported as skipped). This is **non-causal, whole-recording**
  filtering, valid for recorded replay only — never described as prospective,
  causal, or real-time detection.
- **Windows:** 2.0 s windows, 1.0 s stride (overlap 50%). A window is labelled
  positive when ≥50% of it overlaps an independent reference seizure annotation.
  This threshold is fixed in model metadata before any evaluation.
- **Features (per channel, 18 features):** RMS, line length, variance,
  peak-to-peak, spectral entropy, zero-crossing rate, Hjorth mobility/complexity,
  and log/relative power in delta/theta/alpha/beta/gamma bands (`eeg/features.py`).
  8 synthetic channels → 144 features; 18 CHB-MIT bipolar channels → 324 features.
- **Quality flags:** per-window conservative warnings (flat/low variance, extreme
  amplitude, repeated samples, line-noise ratio). Flags are **not** seizure or
  artifact diagnoses and are never used as labels. In the expanded experiment
  (every-10th-window subsample), flag rates were strongly subject/session
  dependent (chb02/chb03: 0.71–0.99 of sampled windows; chb06: 0.028; chb10:
  0.003), i.e. they mostly describe recording conditions, not ictal activity.

## 2. Models

Classical, interpretable classifiers only (no deep learning in v1.0):

| Algorithm | Implementation | Notes |
|---|---|---|
| Logistic regression | `LogisticRegression(class_weight="balanced", max_iter=1500)` after training-only `StandardScaler` | Default; local coefficient attributions |
| Random forest | 250 trees, depth ≤12, `balanced_subsample` | Attributions are *global* importances (BL-007) |
| Hist. gradient boosting | `HistGradientBoostingClassifier(max_iter=250, lr=0.06, class_weight="balanced")` | No native importances → no attribution reported |

Training uses a training-only negative subsample (all positives;
negatives capped at 8× positives, spread evenly across recordings,
`training_only_subsample`). Test/validation data are never subsampled.
Classifiers output **uncalibrated scores**; no probability/calibration claim is made.

## 3. Event formation

Window scores ≥ threshold form runs; runs separated by ≤ merge-gap are bridged;
events shorter than the minimum duration are discarded
(`modeling/events.py`). Event identity is
`SHA256(recording|model|start|end)`; persistence is unique on that key.
Streaming (`OnlineEventTracker`) is an incremental state machine proven
equivalent to the batch aggregator on the audit reproduction case and on
2,000 randomized trials (BL-002). Detection time = end of the first
above-threshold window of the (merged) event.

## 4. Partitioning and leakage controls (BL-001)

All experiments pass through `validate_experiment_partitions`
(`modeling/validation.py`) **before** any training or artifact writes.
Provenance is read from recording/model records, not UI labels:

- the evaluation recording must not be a baseline training recording;
- `final_held_out_cross_subject`: evaluation subject ∉ baseline training subjects;
- adaptation recordings must be distinct from, strictly earlier than, and not
  baseline-training recordings for the evaluation;
- adaptation data must belong to the single personalization subject
  (the evaluation recording's subject; BL-004);
- feedback provenance must be one of `patient`, `clinician`,
  `demonstration_patient`, `simulated_annotation`, with weight > 0;
  uncertain/unanswered events are excluded upstream;
- the decision threshold must be fixed before evaluation.

Evaluation kinds are labelled everywhere (`development_validation`,
`longitudinal_within_subject`, `final_held_out_cross_subject`) and stored in
model/evaluation records. The validation evidence dict is immutable once written.

Feedback authority (BL-004): if an event has any clinician annotation, the
latest clinician label is authoritative for training eligibility and display;
later patient/demo/simulated labels are recorded in the audit trail but do not
override it. Patient/demo/simulated "no" is a weak subjective label (weight
0.35; clinician 1.0), never proof that no seizure occurred.

## 5. Metrics (BL-008)

Window level: precision, sensitivity/recall, specificity, F1, AUPRC
(natural prevalence), positive-window prevalence, confusion matrix,
per-window inference latency (median/p95, measured one window at a time).

Event level is reported in **two matching regimes**:

- **Tolerant (primary):** SzCORE-inspired — references expanded by
  pre/post tolerances (defaults 30 s/60 s for hour-long data; 5 s/5 s for the
  3-minute synthetic demo), merged within 90 s, split at 300 s. Precision
  counts matched *predictions*; sensitivity counts matched *references*.
  Retain exactly as documented in `metrics.py`.
- **Strict (added BL-008):** zero-tolerance temporal overlap, references
  neither merged nor split; every tolerant field is duplicated with a
  `strict_` prefix.

Additional diagnostics: duplicate-aware counts (`duplicate_predictions` =
matched predictions beyond the first per reference;
`references_with_multiple_predictions`), false alarms/hour
(unmatched predictions / evaluated hours; specificity is window-level because
continuous streams have no event-level true-negative count), evaluated
duration, event/window counts, and two distinct latencies that must not be
conflated:

- `median_onset_offset_seconds` — predicted interval start minus reference
  onset (retrospective alignment, **not** notification time);
- `median_emission_latency_seconds` — first `detection_time` (emission moment)
  minus reference onset. Negative values occur when a tolerant-matched
  predicted event began before the annotated onset.

**Clarification:** despite the name, `median_emission_latency_seconds` is
**not measured user-notification latency**. BrainLoop has no notification
system and measures no human/alerting delay; the value is a retrospective
difference between two timestamps inside a finished recording (first
above-threshold window end vs annotated onset). It must never be quoted as
how quickly a user would be alerted.

## 6. Threshold and event-parameter selection

Threshold, minimum duration, and merge gap are tuned **only** on validation
subjects over a predeclared grid (thresholds 0.35–0.75; durations 4/8/16 s;
merge gaps 2/10 s), maximizing pooled validation event F1 (tie-break: lower
FA/h). The winning configuration is locked and applied **once** to final test
subjects. Model selection (algorithm) likewise uses validation only. The
final-test section of `artifacts/chbmit_expanded.json` reports only the
validation-selected model at the locked configuration.

## 7. Personalization

A candidate retrains on representative baseline windows (≤2000 stratified
sample of the baseline training cache) plus up to 30 windows per feedback
event, weighted by provenance (clinician 1.0, others 0.35). It inherits the
parent threshold/event configuration and is compared with the parent on the
identical untouched recording. Promotion requires the BL-005 gate
(`validation.RESEARCH_ACCEPTANCE_CRITERIA`, fixed constants): partition
evidence present, promotable evaluation kind, identical evaluation recording
as parent (the *predeclared primary* recording from the evidence — never
whichever evaluation is newest), reference events present, event sensitivity
not degraded, FA/h not increased. Failing candidates stay inspectable;
rollback = re-promote the archived baseline.

In the expanded CHB-MIT experiment, personalization feedback for chb02 was
**simulated from independent research annotations** on baseline-detected
events (`source=simulated_annotation`) — explicitly not genuine patient
responses. It failed the primary gate (FA/h 8→13 on chb02_16+) and was not
promoted; see `MODEL_CARD.md`.

## 8. Feature cache integrity (BL-006)

Cache keys hash recording content (SHA-256 of samples + sfreq + shape),
annotations (→ labels), channels, preprocessing/feature configs, and a schema
version. Cache hits are verified (feature names, channels, recording/subject
identity, exact expected window count) and recomputed on any mismatch.

## 9. Reproducibility

- Synthetic data: deterministic generator, seed 20261205 (`eeg/synthetic.py`).
- CHB-MIT: selective download + SHA-256 manifest (`eeg/dataset.py`,
  `artifacts/chbmit_manifest.json`); experiment code in
  `scripts/chb_expanded_experiment.py`; registration in
  `scripts/register_chbmit_expanded.py`.
- Full metric JSON: `artifacts/chbmit_expanded.json` (expanded, primary) and
  `artifacts/chbmit_baseline.json` (superseded 4-recording v0.1 experiment,
  preserved for history).
