# MODEL_CARD.md — BrainLoop v1.0 models

All models are **research prototypes**. Scores are uncalibrated classifier
outputs, not clinical probabilities. No model may be used for diagnosis,
treatment, forecasting, emergency response, or live monitoring.

## Synthetic demo models (software validation only)

| Model | Training data | Threshold | Untouched synthetic evaluation (`synthetic_demo_evaluation`, 179 windows, 2 reference events) |
|---|---|---|---|
| `baseline-synthetic-demo-v1` (logistic regression) | Synthetic subjects A+B only (328 windows, 71 positive); demo patient excluded | 0.55 (fixed pre-evaluation) | Window sens. 0.903, spec. 1.000, AUPRC 0.998; event sens./prec. 1.000/1.000 tolerant **and** strict, FA/h 0.0 (full metrics incl. latencies in `artifacts/demo_train.json`) |
| `personalized-synthetic-demo-v1` | Baseline cache + 71 weak windows from 5 demonstration-patient labels (3 yes / 2 no, weight 0.35) | 0.55 (inherited) | Window sens. 0.935, spec. 1.000, AUPRC 0.993; event sens./prec. 1.000/1.000 tolerant and strict, FA/h 0.0. **Promotion gate: PASSED** (identical recording, no sensitivity degradation, no FA increase) → manually promoted in the clean demo; baseline archived, rollback available |

Synthetic seizures are generator patterns (evolving rhythmic discharge).
These numbers validate the software path end-to-end; they are not evidence
about EEG, epilepsy, or detector performance on people.

## Expanded CHB-MIT models (real research data)

Split (predeclared, physical subjects): train = chb01, chb04, chb05;
validation = chb03, chb06; test = chb02, chb10 (15 recordings, 7 subjects;
see `DATASET_MANIFEST.md`). Features: 18 resolved bipolar channels, 324/window.

**Validation comparison** (pooled chb03_01+02 seizures + chb06_01 negatives,
6.01 h; best grid point per algorithm; tuning on validation only):

| Algorithm | Best config (thr/min-dur/merge) | Event sens. | Event prec. | Event F1 | FA/h |
|---|---|---|---|---|---|
| Logistic regression | 0.35 / 16 s / 10 s | 1.000 | 0.200 | **0.333** | 1.33 |
| Random forest | 0.35 / 16 s / 10 s | 1.000 | 0.125 | 0.222 | 2.33 |
| Hist. gradient boosting | 0.35 / 16 s / 10 s | 1.000 | 0.111 | 0.200 | 2.66 |

All three hit the threshold grid's lower edge (0.35) — the grid did not extend
lower, so F1 values are conditional on that bound. Logistic regression was
selected on validation F1 and locked; final test below is that model only.

**Final test (locked config, evaluated once):**

| Recording | Ref. events | Window sens./spec. | AUPRC (prev.) | Event sens. tol./strict | Event prec. | FA/h | Pred. events | Median emission latency |
|---|---|---|---|---|---|---|---|---|
| chb02_01 (none, 1 h) | 0 | —/0.954 | — | — | 0.000 | 6.0 | 6 | — |
| chb02_16 | 1 | 0.904/0.925 | 0.817 (0.087) | 1.000/1.000 | 0.200 | 15.0 | 5 | 7.0 s |
| chb02_16+ | 1 | 0.866/0.488 | 0.453 (0.023) | 1.000/1.000 | 0.111 | 8.0 | 9 | 8.0 s |
| chb02_19 (9 s seizure) | 1 | 1.000/0.847 | 0.018 (0.003) | 1.000/1.000 | 0.154 | 11.0 | 13 | −152 s* |
| chb10_01 (none, 2 h) | 0 | —/0.946 | — | — | 0.000 | 6.5 | 13 | — |

\* Negative emission latency: the tolerant-matched prediction's detection
preceded the annotated onset by 152 s (long merged prediction overlapping the
tolerance-expanded reference). Strict sensitivity is still 1.000 because a
prediction also overlaps the reference itself. This is precisely why BL-008
reports onset offset and emission latency separately.

Interpretation: cross-subject sensitivity on these few seizures is bought at
6–15 false alarms/hour — **not** a usable detector. The v0.1 4-recording
experiment (`artifacts/chbmit_baseline.json`: train chb01 only, chb02_16
AUPRC 0.200, FA/h 45) is preserved unchanged for history; the expanded study
improves AUPRC on chb02_16 (0.817) but false alarms remain prohibitive.

## Personalization candidate — NOT promoted

`chbmit-personalized-chb02-v1`: parent = validation-selected logistic model
above (trained excluding chb02). Adaptation data: baseline replay of
`chb02_16` produced 5 candidate events; labels were **simulated from research
reference annotations** (1 yes overlapping the seizure, 4 no; weight 0.35) —
not genuine patient responses. Primary evaluation `chb02_16+` (identical
data): event sensitivity 1.000 → 1.000, but **FA/h 8.0 → 13.0**, event
precision 0.111 → 0.071, window sensitivity 0.866 → 0.854, AUPRC 0.453 →
0.591. Secondary `chb02_19`: FA/h 11 → 5, precision 0.154 → 0.375 (better,
but secondary and on a 9 s seizure). **BL-005 gate on the predeclared primary
recording: FAILED** (`false alarms/hour increased 8.0 -> 13.0`); the candidate
remains registered as `candidate` for inspection and was not activated. This
negative result is retained deliberately: simulated-annotation feedback on
one short adaptation recording did not safely improve the primary endpoint.

## Intended use / out-of-scope use

- Intended: local hackathon demonstration of an auditable human-in-the-loop
  detection-replay-feedback-adaptation loop on synthetic and public research EEG.
- Out of scope: any clinical or operational use; prospective/causal detection;
  forecasting; probability interpretation; seizure localization from
  attributions (LR attributions are single-window coefficient contributions;
  RF attributions are global importances — BL-007 labels them as such).

## Provenance

Artifacts: `artifacts/models/*.joblib` (local, git-ignored) with training
configs carrying partition-validation evidence, locked configurations, and
feedback records. Metric JSON: `artifacts/chbmit_expanded.json`,
`artifacts/demo_train.json`.
