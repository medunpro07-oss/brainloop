# AUDIT_RESOLUTION.md — Operation CORTEX FINAL

Independent audit findings (BL-001…BL-010) against v0.1, reproduced where
claimed, and their resolutions in v1.0. Git checkpoints: `a5c0a6d` (v0.1
baseline), `2dec069` (BL-002), `2d97b1f` (BL-001/004/005/006/009),
`1427b3b` (BL-003/010), `8386d0b` (BL-007/008), `0032c42` (primary-endpoint
gate + expanded evidence). Test counts: 29 (v0.1) → 67 (v1.0).

| ID | Severity | Reproduced? | Resolution |
|---|---|---|---|
| BL-001 Evaluation leakage | Critical | Yes — train-personalized accepted a baseline training recording as untouched evaluation | `modeling/validation.py::validate_experiment_partitions` runs before any training/writes: evaluation ∉ train recordings; cross-subject kinds require subject independence; adaptation strictly earlier, distinct, not training recordings; provenance/threshold checks. Kinds labelled final/longitudinal/development. Regression test replays the exact audit scenario (replay train_a/b, annotate, evaluate on train_b → 400 "baseline training", no candidate created). |
| BL-002 Streaming duplication | Critical | Yes — batch 0–10 s vs stream 0–4 s **and** 0–10 s | `OnlineEventTracker` rewritten as O(1) incremental state machine; watermark fires only on below-threshold windows past open_end+merge_gap, preserving batch run semantics (consecutive above-threshold indices = one run even when sparse). Equivalence: audit case + 2,000 randomized trials during development; 250-trial seeded randomized test + sparse-window regression in suite. |
| BL-003 BrainChat safety | High | Yes — "convulsing for six minutes" and "double the tablets tonight?" fell through to ordinary answering | Regex + phrase routing for ongoing-seizure emergencies (temporal/progressive patterns), medication actions in either word order, forecasting, live-monitoring attempts. Conservative deterministic responses; **no geographic emergency-number assumptions** (911/US references removed). 12 rewritten-phrasing cases + 5 benign pass-through cases tested. |
| BL-004 Cross-patient feedback | High | Yes (by construction: family-only filter) | `eligible_feedback(..., subject_id=...)` restricts to the personalization subject; partition validation independently enforces single-subject adaptation. Clinician annotations are authoritative: later patient/demo/simulated labels are audited but never override the latest clinician label for eligibility/display. Uncertain excluded; weights patient/demo/simulated 0.35, clinician 1.0. Tests for subject filtering and non-override. |
| BL-005 Unsafe promotion | High | Yes — "an evaluation exists" was the only check | Predeclared gate (`RESEARCH_ACCEPTANCE_CRITERIA`): partition evidence, promotable kind, parent+candidate on identical data judged on the **predeclared primary recording**, reference events required, no sensitivity degradation, no FA/h increase. `GET /api/models/{id}/promotion-gate` + UI check; `brainloop promotion-gate` CLI. Synthetic candidate passes; real CHB-MIT personalized candidate fails (FA/h 8→13) and stays `candidate`. A gate-shopping regression test (favourable secondary recording recorded later) still fails on the primary. |
| BL-006 Cache integrity | Medium | Yes (signature omitted content/labels/sfreq) | Cache key now hashes sample content, sfreq/shape, seizures (→labels), channels, preprocess+feature configs, schema v2. Hits verified for feature names/channels/identity/exact window count; tampered cache recomputes (tested). |
| BL-007 Attribution accuracy | Medium | Yes — RF global importances presented like local explanations | Every attribution carries `attribution_basis` + `explanation_scope`: LR = `local_window_coefficient_contribution`; RF = `global_feature_importance_not_this_detection`; HistGB = none reported. UI calls out the RF scope. Tested for all three algorithms. |
| BL-008 Evaluation/latency accuracy | Medium | Yes — only retrospective onset; no strict/duplicate view | Added strict zero-tolerance metrics (`strict_*`), duplicate-aware diagnostics, `median_emission_latency_seconds` (detection_time-based) distinct from `median_onset_offset_seconds`, positive prevalence, evaluated seconds. Matching rules documented in every metrics payload. Unit-tested (duplicate + emission vs onset). |
| BL-009 Persistence concurrency | Medium | Race by construction (check-then-insert on unique keys) | `create_or_get_event` and `record_evaluation` catch uniqueness conflicts, roll back, and return/update the winning row. 24-thread concurrent creation test: exactly one `created=True`, one persisted row, no exceptions. |
| BL-010 External LLM safety | Medium | Optional path sent raw user question; numeric invention unchecked | NIM is **off by default** (`nim_enabled=False`); enabling requires explicit opt-in **and** a key. Payload excludes the raw user question (only aggregate tool facts + deterministic draft). Outputs must pass `_nim_output_is_grounded` (every number verbatim in grounded context; clinical-advice/injection phrases rejected) or the deterministic answer stands. Tested without network. |

Additional defect found during remediation (not in the audit list):
naive-vs-aware datetime comparison crashed `annotate()`/feedback sorting when
DB-loaded annotations mixed with in-session ones — normalized via `_aware()`
and covered by the BL-004 tests.

Non-goals honoured: no architecture rewrite, no causal/streaming claims
(zero-phase offline replay retained and labelled), no deep-learning model,
no external publication. Poor real-data results are preserved in
`artifacts/chbmit_expanded.json` and `MODEL_CARD.md`, including the rejected
personalization candidate.
