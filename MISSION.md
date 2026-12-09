# MISSION.md — Operation SYNAPSE

## Objective

Deliver BrainLoop v0.1: an executable, local, human-in-the-loop EEG seizure-**detection** research prototype inspired by Goldblum et al., *Nature Medicine* (2026), DOI [10.1038/s41591-026-04680-4](https://doi.org/10.1038/s41591-026-04680-4). This is not a reproduction of the paper's clinical results and is not a medical device.

**Clinical deployment is not authorized.** BrainLoop must never be used for diagnosis, treatment, emergency response, seizure forecasting, implanted-device control, or monitoring unsuspecting people.

## Reconnaissance record — 2026-12-05

### Workspace and runtime

- The workspace initially contained only the supplied 26-page article PDF and `desktop.ini`; there is no starter application to reuse.
- Windows 11, 64-bit; Python 3.14.3; Node.js 24.14.0; npm 11.9.0; Git 2.53.0.
- 14 logical CPUs; approximately 16 GB physical RAM; no `nvidia-smi`/usable NVIDIA GPU detected.
- NumPy, SciPy, scikit-learn, FastAPI, SQLAlchemy, Pytest and related libraries are available. MNE is not initially installed and will be installed in the project virtual environment.
- The direct PDF viewer was unavailable to the model; article text was successfully inspected through local `pypdf` extraction and the public Nature HTML.

### Source research

The article's architecture combines EEG streaming, pretrained seizure detectors, a patient smartphone app, moderated conversational retrieval, weak patient labels and pseudoprospective model fine-tuning. Important facts carried into this implementation:

- Patient answers are weak labels: yes=positive, no=negative, uncertain=unlabeled; no response is also unlabeled.
- The original work evaluated each adaptation on later, unused EEG with independent clinical annotations. Only its validated baseline was deployed during actual patient sessions; personalized deployment was simulated post hoc.
- Original event evaluation used SzCORE conventions, including overlap matching, 30 s preictal/60 s postictal tolerance, 90 s event merging and 5-minute splitting.
- Official source components are listed in the paper:
  - <https://github.com/penn-cnt/Pioneer-Databricks-Release>
  - <https://github.com/penn-cnt/Pioneer-Chat-Release>
  - <https://github.com/penn-cnt/Pioneer-Finetune-Release>
  - <https://github.com/penn-cnt/Pioneer-Analysis-Release>
- **License discrepancy:** the article says GPLv3, but the repositories currently contain the restrictive Penn Academic Software License Agreement. No Pioneer source code will be copied into BrainLoop. The article itself is CC BY-NC-ND 4.0.
- The Pioneer Pennsieve dataset ([10.26275/ju7h-bo8u](https://doi.org/10.26275/ju7h-bo8u)) is large and CC BY-NC-SA 4.0. Version 1 primarily exposes derived outputs, with raw recordings described as forthcoming. It will not be downloaded for this milestone.

### Primary public EEG data

CHB-MIT v1.0.0 (<https://physionet.org/content/chbmit/1.0.0/>, DOI 10.13026/C2K01R) is openly accessible under ODC-By 1.0. It contains 664 EDF files, 256 Hz scalp EEG, mostly 23 channels, and text/WFDB seizure annotations. The complete 42.6 GB database is inappropriate for this milestone. The acquisition tool will retrieve only selected recordings and their summary/checksum metadata, verify SHA-256, retain provenance and never invent labels.

### Lightweight detection rationale

The baseline will use an interpretable Shoeb–Guttag-inspired classical pipeline rather than deep learning: filtered multichannel windows, time-domain and spectral features, training-only scaling and class-weighted logistic regression. Random forest is available as an experiment option. A CNN is deferred because the local subset and compute budget do not justify it. The implementation is original and does not claim parity with SPaRCNet, ONCET, WaveNet or the paper's clinical results.

## Architecture decisions

1. **Local modular monolith:** FastAPI, SQLAlchemy/SQLite, NumPy/SciPy/scikit-learn and MNE; Next.js/TypeScript/Tailwind frontend. No cloud service is required.
2. **One vertical slice first:** deterministic synthetic recordings → baseline training → accelerated recorded replay → inference-derived candidates → persistent feedback → candidate retraining → untouched future evaluation → BrainChat.
3. **Real and synthetic data are separate and visibly labeled.** Synthetic annotations are generator metadata, not clinical evidence. The application must run offline after dependencies are installed.
4. **Leakage controls:** biological subject grouping for subject-independent baselines; training-only transforms; chronological adaptation before evaluation; evaluation recordings excluded from adaptation; independent reference annotations remain unchanged.
5. **Models are immutable versioned artifacts.** Retraining creates a candidate only. Promotion and rollback are explicit, auditable actions; baseline artifacts are retained.
6. **Scores are not clinical probabilities.** Candidate intervals are generated by threshold/persistence/merge rules and deduplicated by recording/model/time identity.
7. **BrainChat is retrieval-first and read-only.** Typed repository tools and a deterministic local responder are mandatory. An optional NVIDIA NIM-compatible provider may rephrase grounded facts but cannot query arbitrary SQL or override safety validation.
8. **Offline replay is explicitly not live patient monitoring.** Zero-phase offline filtering is acceptable for recorded replay and will not be represented as a causal deployment pipeline.

## Execution plan and verification gates

### Phase I — Scientific foundation
- Implement EDF/CSV ingestion, channel/sampling metadata, CHB-MIT summaries, filtering, quality flags, sliding windows, features and deterministic synthetic EEG.
- Implement selective acquisition, SHA-256 manifest, patient-separated training/evaluation and versioned baseline artifacts.
- Gate: feature/unit tests and a real-data baseline/evaluation run, or an explicitly recorded external-access blocker.

### Phase II — Adaptive intelligence
- Implement persistence, event formation/deduplication, yes/no/uncertain feedback, weak-label weighting, representative baseline retention, chronological evaluation, candidate promotion and rollback.
- Gate: integration tests prove uncertain/no-response exclusion and evaluation/adaptation isolation.

### Phase III — Product engineering
- Implement REST/WebSocket replay, waveform streaming, responsive overview/monitoring/patient/clinician/adaptive workspaces and guided demo.
- Gate: API integration test, frontend production build and executed browser smoke workflow at desktop/mobile sizes.

### Phase IV — Conversational intelligence
- Implement typed read-only retrieval, safety routing, deterministic responses, audit history and optional server-side NIM configuration.
- Gate: questions return database-backed values; unavailable measures remain unavailable; safety tests pass.

### Phase V — Release
- Run the complete demo after a clean restart, collect actual metrics/latency, run tests/builds and finish all required documents.
- Gate: no unexecuted test or invented metric is reported as complete.

## Scientific assumptions

- Window labels use the fraction of a window overlapping independent seizure annotations; the default positive threshold is 0.5 and is recorded in model metadata.
- Artifact quality flags are warnings, not proof that activity is non-seizure. Aggressive amplitude rejection could discard ictal EEG.
- Interictal spikes, movement and seizures are not treated as one waveform class. Features and temporal persistence provide only a limited baseline; errors are expected.
- Specificity is window-level because continuous event streams have no natural event-level true-negative count. Event-level sensitivity, precision/F1 and false alarms/hour are separately defined in scientific methods.
- AUPRC is computed at natural evaluation prevalence. No calibration claim is made for classifier scores.
- Small synthetic and CHB-MIT subsets support software validation only, not clinical efficacy, external generalization or prospective validation.
