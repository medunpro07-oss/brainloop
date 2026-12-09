# LIMITATIONS.md — BrainLoop v1.0

BrainLoop v1.0 is a hackathon research prototype. **Clinical deployment is
not authorized** and nothing here is a medical device. Known limitations, in
descending order of severity for interpretation:

## Scientific limitations

1. **Cross-subject false-alarm rate is prohibitive.** The locked final-test
   model reaches event sensitivity 1.000 on the three seizure-containing test
   recordings only at 6–15 false alarms/hour with event precision 0.11–0.20
   (`MODEL_CARD.md`). AUPRC varies from 0.018 to 0.817 by recording. Do not
   quote the sensitivity without the false-alarm rate.
2. **Tiny real-data sample.** Expanded study: 7 subjects, 10 reference seizures
   in the selected files, 2 validation seizures for all tuning. Confidence
   intervals would be extremely wide; results are exploratory pipeline
   evidence, not a benchmark. The validation grid's best threshold sat at its
   lower boundary (0.35), so tuned F1 is conditional on the grid.
3. **Real-data personalization failed its primary endpoint.** Simulated
   annotation feedback (not patient responses) on chb02_16 worsened FA/h on
   chb02_16+ (8→13) and the BL-005 gate correctly refused promotion. The
   secondary recording improved, but secondary/endpoints-shopping is exactly
   what the predeclared primary recording prevents.
4. **Adjacent-segment personalization.** `chb02_16+` is the immediate
   continuation of `chb02_16`; the primary personalization gap is minutes,
   not days. Within-subject drift over clinically interesting timescales is
   untested.
5. **Weak-label noise is unmodelled beyond weighting.** Patient/demo/simulated
   "no" answers are treated as weight-0.35 negatives; a negative subjective
   response is not proof no seizure occurred. Clinician labels (weight 1.0,
   authoritative on conflict) are the only strong labels, and none exist in
   the synthetic demo.
6. **Scores are uncalibrated.** No calibration, prevalence adjustment, or
   probability interpretation is supported. AUPRC at natural prevalence is
   reported precisely because thresholds/scores do not transfer across subjects.
7. **Quality flags are session-dominated.** Flag rates ranged 0.3%–99% by
   recording (subsampled), tracking subject/session conditions rather than
   seizures. They are warnings for inspection, never labels or rejections.

## Engineering limitations

8. **Offline only.** Preprocessing is zero-phase over complete recordings;
   replay streams precomputed frames at accelerated speed. There is no
   causal filter, no streaming hardware path, and no prospective detection
   claim anywhere in the UI or docs.
9. **Detection latency semantics.** `detection_time` is the end of the first
   above-threshold 2 s window — retrospective to the recording, and tolerant
   matching can produce negative emission latencies (see `MODEL_CARD.md`).
   Offline "latency" numbers must not be read as notification performance.
10. **Basename compute.** Feature extraction is ~40 s per hour of EEG
    (single-threaded Welch features); the CHB-MIT subset downloads at
    ~0.3–0.5 MB/s from PhysioNet. Full-database experiments are out of scope.
11. **BrainChat scope.** Deterministic template/tool answers only by default.
    The optional NIM path is off unless explicitly enabled, never receives
    raw user questions, and its output must pass numeric-grounding validation
    or the deterministic answer is used. BrainChat answers only what typed
    tools can ground; anything else is reported unavailable.
12. **Single-node SQLite persistence.** Concurrency safeguards (unique
    event keys, conflict-tolerant upserts) target simultaneous REST+WS replay
    on one machine, not multi-process deployment.

## What would be needed next (not in v1.0 scope)

Larger multi-subject validation with held-out sites, causal filtering with
prospective latency measurement, calibrated probabilities with reliability
diagrams, clinician-adjudicated feedback (not simulated), and any regulatory
review — all outside this hackathon release.
