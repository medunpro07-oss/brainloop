# BrainLoop — The Field Guide

**Understand the signal. Build the intelligence.**

BrainLoop v1.0.0 is an educational research prototype for offline EEG replay, candidate-event review and supervised personalization. Use synthetic or appropriately licensed, de-identified research data. Clinical deployment, live alerts, diagnosis, treatment and emergency use are outside this project.

## Contents

1. [Getting started](#getting-started)
2. [Scientific foundations](#scientific-foundations)
3. [Using BrainLoop](#using-brainloop)
4. [Bring your own intelligence](#bring-your-own-intelligence)
5. [Train your own models](#train-your-own-models)
6. [Reinforcement learning research extension](#reinforcement-learning-research-extension)
7. [Reproducing the research](#reproducing-the-research)

## Getting started

The motivating question is whether feedback on candidate events can improve a detector on later recordings. Goldblum and colleagues studied human–AI collaboration in a prospective single-center observational study with scalp and intracranial EEG, automated detection and bidirectional smartphone interaction. BrainLoop implements a local learning exercise with synthetic EEG and archived scalp EEG. Its signal processing uses complete recordings and I/O marked as replay. It has no implanted device, stimulation pathway or prospective patient monitoring. [Nature Medicine paper](https://doi.org/10.1038/s41591-026-04680-4)

### Install the tools

Install [Git for Windows](https://git-scm.com/download/win), [Python](https://www.python.org/downloads/windows/), and [Node.js](https://nodejs.org/). Make them available on PATH, then reopen PowerShell and run `git --version`, `python --version`, and `node --version`. The project declares Python 3.11 or newer. The release verification host uses Python 3.14.3 and Node.js 24.14.0. Use Node.js 20 or newer as documented by the project. Windows PowerShell 5.1 or PowerShell 7 can run the scripts. Choose a normal user-owned workspace directory.

### Clone, build and launch

The GitHub repository requires access from the owner. Alternatively, extract the local source archive and run the same setup from its root.

```powershell
Set-Location ([Environment]::GetFolderPath('MyDocuments'))
git clone https://github.com/medunpro07-oss/brainloop.git
Set-Location brainloop
.\scripts\setup.ps1
.\scripts\start.ps1
```

Setup creates `.venv`, installs Python requirements, runs `npm ci` and builds Next.js, initializes SQLite and seeds the synthetic baseline and adaptation recording. Seeding reuses a registered baseline. Start opens the web app on [port 3000](http://127.0.0.1:3000) and the FastAPI server on [port 8000](http://127.0.0.1:8000/docs). Both bind to loopback. After setup the synthetic demo and deterministic BrainChat work offline.

For direct control over the processes, run these commands from the repository root in separate PowerShell windows. Press Ctrl+C in each window to stop the corresponding service. Restart the API after changing its configuration and rebuild the frontend after changing `NEXT_PUBLIC_API_URL`.

```powershell
# Terminal 1
$env:PYTHONPATH = 'backend'
.\.venv\Scripts\python.exe -m brainloop.cli serve
```

```powershell
# Terminal 2
Set-Location frontend
npm.cmd run start -- --port 3000 --hostname 127.0.0.1
```

### Troubleshooting

| Symptom | What to check |
| --- | --- |
| Git access denied or repository unavailable | Authenticate as an account granted access to the private repository. Check the URL with the owner. |
| Python or Node command missing | Install the runtime and reopen PowerShell. Verify `python --version` and `node --version`. |
| PowerShell blocks scripts | If permitted by your organization, run the reviewed local script in a child shell using `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1`. The manual commands in the README also work. |
| Port already in use | Run `Get-NetTCPConnection -LocalPort 3000,8000 -State Listen`. Identify the owning process and stop only your prior server. |
| Dependency install fails | Read the failing package and check runtime architecture, network access and disk space. Use `python -m pip` rather than the standalone shim. Keep the SQLAlchemy constraint and the frontend lockfile. |
| Frontend reports API unavailable | Check [API health](http://127.0.0.1:8000/health), API logs and CORS origins. The default allows both localhost spellings. |
| Model file missing | Use a new isolated data, SQLite and artifact directory for a fresh synthetic seed. A registered model row can outlive its model file. Recover trusted files or reproduce them in a separate run. |
| Research recordings missing | The source distribution omits EDF data. Follow the licensed acquisition and registration steps in the reproduction chapter. |

## Scientific foundations

Epilepsy involves a tendency toward recurrent seizures. During some seizures, patterns of electrical activity change. EEG measures voltage differences through electrodes. Scalp EEG uses electrodes on the head and captures mixtures of signals. Intracranial electrodes record closer to targeted tissue and require a clinical implantation procedure. A scalp demonstration cannot establish performance on intracranial or prospective recordings.

**Interictal** means between seizures, **preictal** means before an onset, **ictal** means during a seizure, and **postictal** means after it. These are concepts for describing time, not labels that BrainLoop can reliably infer. Detection finds patterns in a segment already acquired. Prediction would estimate the risk of a future onset and needs a separate protocol.

**Sampling frequency** in Hz is the number of samples per second per channel. **Artifacts** can come from motion, poor electrode contact, muscles or electrical interference. Filtering attenuates parts of the spectrum. BrainLoop’s offline filters can use samples on both sides of a point. This is one reason recorded replay cannot establish live performance.

BrainLoop slices signals into overlapping windows. The default feature window is 2 seconds with 1-second steps. Features summarize amplitude, variation, signal complexity and the power distributed across frequency bands. The classifier scores each window. A threshold, a minimum candidate duration and a merge rule turn scored windows into intervals. Those intervals remain candidates for research review. Score values are uncalibrated classifier outputs.

A patient’s recollection can inform the label through weak supervision. Clinician review is recorded separately and takes precedence. The model can learn from eligible labels from earlier recordings of the same subject, then face evaluation on a reserved recording. Promotion requires an explicit action behind the gate.

![Recorded EEG flows through preprocessing, feature extraction, classification, event aggregation, feedback, personalization, evaluation and promotion.](diagrams/research-pipeline.svg)

The conversational layer retrieves structured facts from the local repository to explain results. EEG scoring belongs to the separate classifier, and the gate reads recorded evaluation metrics. Forecasting, RL, novel neural detector architectures and clinical intervention described later are research topics beyond the implemented pipeline. [Scientific methods](../SCIENTIFIC_METHODS.md)

## Using BrainLoop

### Overview

Read the dataset provenance and model context before starting. The workflow and event register reflect stored data. Choose **Guided demo** to seed and follow the synthetic path. Real research data appear when registered, with a distinct source and partition.

![Overview with the research loop and inventory.](screenshots/overview-desktop.png)

### Monitoring

Select a recording and compatible model, then use **Play replay**, **Pause**, **Resume** or **Reset replay**. Choose speed before starting. The channel gutter names the montage pairs. Timing is relative to the recording, and the scale is in microvolts per lane. Preview uses stored signal samples. During replay the scope shows filtered frames and a score trace, with a dashed threshold and shaded candidate intervals. A quality flag identifies a segment to inspect. It does not change its clinical interpretation. Batch replay is available separately and events are persisted with deduplication.

![Monitoring scope with active replay signal and classifier scores.](screenshots/monitoring-replay-desktop.png)

### Event Review

Choose a candidate from the list or mobile picker. Inspect the time interval, waveform and classifier score. Use **Model, attribution and timing** for provenance. Logistic-regression contributions are model features for inspection. Global feature importance, when available, describes model behavior across data. Neither localizes a seizure. **Yes**, **No**, and **Unsure** preserve the reviewer’s judgment. A subjective No does not establish seizure absence. The API stores patient and clinician annotations separately. Uncertain labels cannot train a candidate.

![Event Review with waveform and candidate interval.](screenshots/events-desktop.png)

### Adaptive Intelligence

Compare the baseline and the personalized candidate on the same primary evaluation recording. Check provenance, strict and tolerant results, and the gate decision. A gate pass permits a manual promotion. A baseline can be reactivated for rollback. The CHB-MIT experiment’s primary false alarms rose from **8 to 13 per hour**. The real candidate stayed inactive, even though its AUPRC rose and the secondary recording’s false alarms decreased. These are different endpoints and the primary recording governs promotion.

![Adaptive Intelligence showing the real-data gate refusal.](screenshots/adaptive-desktop.png)

### BrainChat

Try “How many unreviewed events are there?”, “Which model is active?”, or “How well did the personalized model perform?” Answers use typed repository tools and carry source attribution where an answer has evidence. The default responder is deterministic and local. Safety routing can return a response before any retrieval or provider call.

![BrainChat with grounded answers and attributed sources.](screenshots/chat-desktop.png)

### Patient Logs

Use **New entry** for a symptom, medication or sleep entry and filter the journal by type. Entries supply context for the research demonstration. Use fictional demonstration content. Keep identifiers and actual medical details out of the journal and BrainChat.

![Patient journal populated with synthetic examples.](screenshots/logs-desktop.png)

See the [guided walkthrough](../DEMO_GUIDE.md) for the complete demonstration sequence.


## Bring your own intelligence

### A. Conversational intelligence

BrainChat answers through typed repository calls. An optional provider rephrases only after safety and retrieval run. The server posts to `BRAINLOOP_NIM_BASE_URL` with `/chat/completions` appended. It sends a bearer key, configured model, `messages`, `temperature` and `max_tokens`, and reads `choices[0].message.content`. Keep the base URL at the API root, including `/v1` where required. The app rejects unsupported or unsafe responses and falls back to the local answer. This is guarded rephrasing, without an exhaustive factual-safety guarantee.

| Provider | Support |
| --- | --- |
| Deterministic local responder | Implemented and exercised end-to-end. Default. |
| NVIDIA NIM | Native configuration. Payload, policy and fallback covered by tests. No live provider qualification in this release. |
| OpenRouter, OpenAI-compatible inference | May fit the existing contract when the selected endpoint accepts the request and response shape. Untested against live endpoints. |
| Ollama, LM Studio or another local server | Compatibility is conditional on serving the OpenAI-compatible chat-completions endpoint with the required model name, request fields and bearer-header behavior. Their native APIs require an adapter. |

Get a key and model identifier from your selected provider’s official dashboard. Create a git-ignored `.env` in the repository root. The example below keeps the provider disabled until you deliberately change it.

```dotenv
BRAINLOOP_NIM_ENABLED=false
BRAINLOOP_NIM_BASE_URL=https://integrate.api.nvidia.com/v1
BRAINLOOP_NIM_MODEL=meta/llama-3.1-8b-instruct
BRAINLOOP_NIM_API_KEY=YOUR_PROVIDER_KEY
```

After opting in, restart the API. With synthetic data only, send a benign research question and inspect the response’s `provider` field. `nvidia-nim` confirms that a configured provider answer was accepted. `deterministic` indicates the local path, which can include fallback. A health response establishes API readiness only. Revert with `BRAINLOOP_NIM_ENABLED=false`, remove the key and restart. Keep keys out of build-time frontend variables.

The raw question is excluded from the external request. Retrieved facts and the draft answer still leave the machine. Those facts can contain recording identifiers and user-entered details, depending on the tool. Use fabricated entries, and verify retention terms before sending anything. [Third-party notices](../THIRD_PARTY_NOTICES.md)

### B. EEG signal intelligence

The repository implements logistic regression, random forest and histogram gradient boosting. A scikit-learn pipeline fits a scaler on training data and scores the positive class. The current feature vector has 18 features per channel in exact channel-then-feature order. It includes RMS, line length, variance, peak-to-peak amplitude, entropy, zero crossings, Hjorth measures and absolute log and relative Welch power across five bands. The expanded 18-channel study uses 324 features per window.

Use EDF or the supported CSV reader. The internal recording is a finite numeric array of shape **channels × samples**, in microvolts, with sampling rate, ordered channel names, subject and recording identifiers, provenance, and reference interval start/end in recording seconds. Channel-name resolution is explicit. An incompatible montage or ordering requires remapping and validation before scoring.

Format-v1 `ModelBundle` serializes a scikit-learn pipeline, model ID, family, kind, ordered channels and features, threshold, preprocessing and feature configuration, and training metadata into a local joblib file. Keep the bundle and registered model metadata consistent. The threshold defines an operating point selected before the final test. It does not calibrate probability. The repository registers distinct versions and evaluations, preserves parent lineage, and changes the active version only by explicit promotion. **Load joblib or pickle only from a trusted build you control. They can execute code when loaded.**

#### Custom weights extension blueprint

There is no generic upload or plug-in loader. First decide whether your estimator can conform to format-v1 and the scikit-learn interface. Otherwise implement an isolated adapter and update the call sites that load, score, explain and gate a model. Declare its accepted window dimensions and units, sampling-rate rule, ordered montage, compatible preprocessing, trained feature schema or raw input contract, positive-class score semantics, operating point, provenance, dependencies and artifact identity. Adapters for raw-sequence models need a distinct input interface. Return bounded scores and honest attribution metadata. Test schema rejection, score shape and recorded replay on synthetic data. Produce held-out evidence before considering promotion.

### C. Adaptive intelligence

Eligible patient or demonstration Yes/No labels weigh 0.35. Eligible clinician labels weigh 1.0 and take precedence. Unsure is excluded. The adaptation filter considers subject, model family and chronological order, and the partition validator rejects overlap or invalid provenance. Candidate retraining combines eligible feedback windows with the saved baseline training cache. The parent and candidate are evaluated on identical reserved data. The gate requires the relevant partition evidence, a valid primary comparison with reference events, no event sensitivity drop and no increase in false alarms per hour. The existing implementation is supervised with weak labels. Neural online updates and RL are future work.

## Train your own models

### Start with a supported synthetic workflow

From a scratch copy after setup, use the following commands. Each command operates against that copy’s local SQLite and artifacts. The training endpoint records results and returns a candidate ID. The final manual promotion is a separate action.

```powershell
$env:PYTHONPATH = 'backend'
$python = '.\.venv\Scripts\python.exe'
& $python -m brainloop.cli init-db
& $python -m brainloop.cli seed-demo
& $python -m brainloop.cli replay synthetic_demo_adaptation --model-id baseline-synthetic-demo-v1
& $python -m brainloop.cli demo-feedback
& $python -m brainloop.cli train-personalized --baseline-id baseline-synthetic-demo-v1 --evaluation-recording-id synthetic_demo_evaluation
# Substitute the returned candidate_model_id.
$candidate = 'returned-candidate-model-id'
& $python -m brainloop.cli promotion-gate $candidate
# Only after reviewing a passing gate:
& $python -m brainloop.cli promote $candidate
# Rollback:
& $python -m brainloop.cli promote baseline-synthetic-demo-v1
```

The CLI `train-baseline` command targets the built-in synthetic baseline. It accepts no custom dataset option. For training and registering a new research baseline, use the experiment and registration code as a reference.

### Developer sequence for another dataset

1. Acquire data you can lawfully use. Keep EDFs and identifiable information outside Git.
2. Read signals through `read_edf` or `read_csv_eeg` and import reference intervals in seconds. Verify units, timestamps and channel order against the source.
3. Record origin, license, pseudonymous subject, session order, checksums, sample rate, montage and annotation provenance in a manifest.
4. Assign disjoint subjects to train, validation and test before inspecting held-out scores. For personalization, reserve a later, separate same-subject session. Group repeated files and subject aliases together.
5. Extract windows with `extract_recording_features`. Fit the scaler, class sampling and model on training partitions only.
6. Fit with `train_baseline` or the existing study driver. Compare logistic regression, random forest and boosting under the same partition rules.
7. Select threshold, merge gap and candidate duration on validation data for a predeclared objective. If researching probability calibration, learn it on an appropriate non-test split and report it separately.
8. Lock the selection and evaluate once on the held-out data. Save event and window results, uncertainty and failure modes.
9. Save a trusted bundle and register the version and evidence using the repository API pattern in the CHB-MIT registration script.
10. Replay with the selected version, collect sourced labels, and train a candidate only on eligible earlier feedback. Re-run both versions on the identical reserved data and inspect the gate.

**Extension blueprint.** A 1D CNN can learn local waveform patterns. LSTMs and GRUs can represent sequential context. Time-series Transformers can compare longer windows with a greater compute and data budget. Transfer learning or self-supervised representations may help when labeled samples are scarce. Active learning can allocate a limited review budget. Compare each approach to the current baseline on unchanged splits, and protect the reserved test set from pretraining leakage and query selection.

## Reinforcement learning research extension

**Future work.** BrainLoop’s current learning path uses supervised fitting. RL is an optional simulation experiment and may perform worse than a fixed, calibrated rule.

![An offline recording simulator exposes state, accepts bounded research policies and evaluates them against hidden references.](diagrams/rl-sandbox.svg)

A Gymnasium-style simulator could build state from prior scores, quality flags, recent candidates, uncertainty and a review-budget counter. Actions select bounded detector configurations, request an offline annotation or defer an uncertain interval. Score a policy against independent reference intervals, false alarms, missed references and use of review budget. Keep reference labels hidden from the policy’s observations.

```text
# Conceptual simulation pseudocode
for recording in locked_partition:
    observation = simulator.reset(recording, hide_reference_labels=True)
    while simulator.has_more_windows():
        action = research_policy.choose(observation, bounded_actions)
        observation = simulator.step(action).public_state
    outcomes = evaluator.compare(simulator.action_log, independent_references)
report_sensitivity_false_alarms_and_review_cost(outcomes)
```

A policy that suppresses all detections could earn a deceptively good false-alarm reward. Require an independently measured sensitivity floor and report both alert and review burden. Start with a fixed threshold, a supervised uncertainty rule or a contextual bandit. Offline RL requires logged action coverage and a credible off-policy evaluation. PPO is a possible simulator-only comparator when trajectories and reward assumptions can be validated. Keep train, development and held-out sessions separate. Stress-test distribution shifts, reward shortcuts and reference leakage. The simulator must have zero connectivity to devices, stimulation, medication, emergency responses or live clinical alerts.

## Reproducing the research

### Synthetic results

The base model trained on synthetic subjects A and B. Five demonstration labels provided 71 weak windows for personalization. The reserved synthetic evaluation had 179 windows and two reference events. Window sensitivity went from **0.903 to 0.935**. Window specificity stayed **1.000** and AUPRC moved from **0.998 to 0.993**. Event sensitivity and precision stayed **1.000** under strict and tolerant views, with **0.0 false alarms/hour** in both versions. This gate passed and the recorded demo manually promoted the candidate. These results validate the software path. [Synthetic evidence](../artifacts/demo_train.json)

### CHB-MIT results

The expanded study selected 15 recordings across seven physical subjects. Training subjects were **chb01, chb04, chb05**. Validation subjects were **chb03, chb06**. Test subjects were **chb02 and chb10**. The historical v0.1 study had already used chb02, so the expanded protocol’s held-out split does not make that subject an entirely unseen external cohort. Use a genuinely independent cohort for external validation.

Logistic regression won the validation event-F1 comparison, with a threshold of **0.35**, a minimum duration of **16 seconds** and a merge gap of **10 seconds**. On the three seizure-containing final recordings, strict and tolerant event sensitivity were **1.000** for this tiny sample, while precision ranged **0.111–0.200**. Across all final test recordings, false alarms ranged **6–15 per hour**. On the primary personalization recording `chb02_16+`, event sensitivity held at **1.000**, event precision fell **0.111 → 0.071**, AUPRC rose **0.453 → 0.591**, and false alarms rose **8 → 13 per hour**. The promotion gate failed. The earlier adaptation recording used simulated annotation labels from the dataset. The secondary false-alarm improvement did not override the primary gate. [Expanded evidence](../artifacts/chbmit_expanded.json) · [Model card](../MODEL_CARD.md)

### Reproduce in a scratch checkout

The experiment script writes results under its own repository root. Keep the release artifacts intact by running this sequence in a separate copy, after installing dependencies. The experiment recomputes and writes the outputs that the registration script uses.

```powershell
$env:PYTHONPATH = 'backend'
$python = '.\.venv\Scripts\python.exe'
& $python -c "from brainloop.eeg.dataset import acquire_chbmit_subset; print(acquire_chbmit_subset('data/real/chbmit'))"
& $python scripts/chb_expanded_experiment.py
& $python scripts/register_chbmit_expanded.py
```

The [dataset manifest](../DATASET_MANIFEST.md) identifies selected recordings and source checksums. Cite Guttag’s CHB-MIT database, the original work by Ali Shoeb, and PhysioNet as requested by the dataset provider. [PhysioNet dataset and citations](https://physionet.org/content/chbmit/1.0.0/)

### Read the metrics

| Measure | Interpretation |
| --- | --- |
| Precision | Fraction of predicted positives matched to a reference under the stated rule. |
| Recall or sensitivity | Fraction of reference positives detected. |
| Specificity | Fraction of negative windows correctly rejected. Window and event units differ. |
| F1 | Harmonic mean of precision and recall. |
| AUPRC | Area under the precision–recall curve across score thresholds. Interpret alongside positive prevalence. |
| False alarms per hour | Unmatched predicted events divided by evaluated recording hours. |
| Strict and tolerant matching | Strict uses zero tolerance. Tolerant expands reference intervals according to the evaluation configuration. |
| Recording-internal latency | The recording position of onset or detection compared with reference onset. Long merged events can yield negative offsets. Real notification latency also needs end-to-end prospective timing. |

A small sample and high false-alarm burden limit clinical interpretation. Offline zero-phase preprocessing, simulated labels and retrospective timings do not establish prospective detection, forecasting or patient benefit. [Methods](../SCIENTIFIC_METHODS.md) · [Limitations](../LIMITATIONS.md) · [Audit record](../AUDIT_RESOLUTION.md)
