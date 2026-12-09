"""Expanded CHB-MIT experiment (CORTEX §3/§4). Predeclared split; tuning on
validation only; final test evaluated once with the locked config for the
validation-selected algorithm. Evidence -> artifacts/chbmit_expanded.json.

Run from the workspace root:  python scripts/chb_expanded_experiment.py
Prerequisite: EDFs under data/real/chbmit (see DATASET_MANIFEST.md).
"""
import sys, time, json, copy
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
from pathlib import Path
import numpy as np
from brainloop.eeg.dataset import prepare_recording
from brainloop.eeg.features import FeatureConfig, extract_recording_features
from brainloop.eeg.preprocessing import preprocess, signal_quality
from brainloop.modeling.baseline import train_baseline, fit_pipeline, ModelBundle
from brainloop.modeling.events import EventConfig, scores_to_events
from brainloop.modeling.metrics import EvaluationConfig, evaluate_model, event_metrics
from brainloop.modeling.validation import validate_experiment_partitions
from brainloop.modeling.adaptation import _representative_baseline, _event_rows

_WS = Path(__file__).resolve().parent.parent
ROOT = _WS / "data" / "real" / "chbmit"
CACHE = _WS / "data" / "cache" / "chbexp"; CACHE.mkdir(parents=True, exist_ok=True)
TMP = _WS / "artifacts" / "chbexp_tmp"; TMP.mkdir(parents=True, exist_ok=True)
FC = FeatureConfig(compute_quality=False)
EVAL_CFG = EvaluationConfig()  # SzCORE-inspired defaults for hour-long recordings

SPLIT = {
    "train": ["chb01_01", "chb01_03", "chb01_15", "chb05_06", "chb05_13", "chb04_01", "chb04_05"],
    "validation": ["chb03_01", "chb03_02", "chb06_01"],
    "test": ["chb02_01", "chb02_16", "chb02_16+", "chb02_19", "chb10_01"],
}
ALL = SPLIT["train"] + SPLIT["validation"] + SPLIT["test"]
SEED = 20261205

t_start = time.time()
recordings, datasets, timings = {}, {}, {}
for rid in ALL:
    cache_path = CACHE / f"{rid}_features.npz"
    t = time.time()
    rec = prepare_recording(ROOT, rid)
    recordings[rid] = rec
    if cache_path.exists():
        from brainloop.eeg.types import FeatureDataset
        ds = FeatureDataset.load_npz(cache_path)
        src = "cache"
    else:
        ds = extract_recording_features(rec, feature_config=FC)
        ds.save_npz(cache_path)
        src = "extract"
    datasets[rid] = ds
    timings[rid] = {"seconds": round(time.time()-t, 1), "source": src,
                    "windows": len(ds.y), "positive_windows": int(ds.y.sum()),
                    "duration_s": rec.duration, "seizures": [list(s) for s in rec.seizures],
                    "subject_id": rec.subject_id}
    print(rid, src, f"{timings[rid]['seconds']:.1f}s", "win", len(ds.y), "pos", int(ds.y.sum()), flush=True)

# ---- train three algorithms on train subjects only
bundles, sampled_cache = {}, {}
for algo in ["logistic_regression", "random_forest", "hist_gradient_boosting"]:
    b, sampled = train_baseline([datasets[r] for r in SPLIT["train"]], f"chbexp-{algo}", "chbmit-exp",
                                TMP / f"{algo}.joblib", TMP / f"{algo}_cache.npz",
                                algorithm=algo, seed=SEED)
    bundles[algo] = b; sampled_cache[algo] = sampled
    print("trained", algo, "subjects", b.training_config["train_subjects"], "sampled", len(sampled.y), "pos", int(sampled.y.sum()), flush=True)

# ---- precompute validation scores once per algorithm; grid on validation ONLY
val_scores = {a: {r: bundles[a].score_features(datasets[r].X) for r in SPLIT["validation"]} for a in bundles}
THRESHOLDS = [0.35, 0.45, 0.55, 0.65, 0.75]
MIN_DURS = [4.0, 8.0, 16.0]
MERGES = [2.0, 10.0]

def pooled_event_metrics(scores_by_rec, thr, min_dur, merge):
    tp = fp = fn = refs = 0; hours = 0.0; wins = {}
    for rid, scores in scores_by_rec.items():
        ds = datasets[rid]; rec = recordings[rid]
        ev = scores_to_events(ds.starts, ds.ends, scores, EventConfig(threshold=thr, minimum_duration_seconds=min_dur, merge_gap_seconds=merge))
        m = event_metrics(ev, rec.seizures, rec.duration, EVAL_CFG)
        wins[rid] = m
        tp += m["event_tp_predictions"]; fp += m["event_fp_predictions"]; fn += m["event_fn_references"]
        refs += m["reference_events"]; hours += m["evaluated_hours"]
    sens = (refs - fn) / refs if refs else None
    prec = tp / (tp + fp) if tp + fp else 0.0
    f1 = 2 * prec * sens / (prec + sens) if sens is not None and prec + sens > 0 else 0.0
    return {"event_sensitivity": sens, "event_precision": prec, "event_f1": f1,
            "false_alarms_per_hour": fp / hours if hours else None,
            "tp": tp, "fp": fp, "fn": fn, "reference_events": refs, "evaluated_hours": hours}, wins

grid_results = {}
best = {}  # algo -> (config, pooled)
for algo in bundles:
    rows = []
    for thr in THRESHOLDS:
        for md in MIN_DURS:
            for mg in MERGES:
                pooled, _ = pooled_event_metrics(val_scores[algo], thr, md, mg)
                rows.append({"threshold": thr, "min_duration_s": md, "merge_gap_s": mg, **pooled})
    rows.sort(key=lambda r: (r["event_f1"], -(r["false_alarms_per_hour"] or 1e9)), reverse=True)
    grid_results[algo] = rows
    best[algo] = rows[0]
    print("VALIDATION BEST", algo, rows[0], flush=True)

selected_algo = max(best, key=lambda a: (best[a]["event_f1"], -(best[a]["false_alarms_per_hour"] or 1e9)))
locked = best[selected_algo]
print("SELECTED (validation only):", selected_algo, locked, flush=True)

def apply_locked(bundle):
    b = copy.deepcopy(bundle)
    b.threshold = float(locked["threshold"])
    b.training_config = {**b.training_config,
                         "event_minimum_duration_seconds": float(locked["min_duration_s"]),
                         "event_merge_gap_seconds": float(locked["merge_gap_s"]),
                         "selection": f"algorithm+threshold+event params selected on validation subjects only; locked config={locked}"}
    return b

# ---- FINAL TEST: selected algorithm only, locked config, once
sel_bundle = apply_locked(bundles[selected_algo])
test_results = {}
for rid in SPLIT["test"]:
    rec = recordings[rid]
    m, matrix, ev = evaluate_model(sel_bundle, datasets[rid], rec.seizures, rec.duration, EVAL_CFG)
    test_results[rid] = {"metrics": m, "confusion_matrix": matrix, "n_predicted_events": len(ev),
                         "predicted_events": ev[:30], "seizures": [list(s) for s in rec.seizures]}
    print("TEST", rid, "sens", m["event_sensitivity"], "prec", m["event_precision"], "FA/h", m["false_alarms_per_hour"], "auprc", m["auprc"], flush=True)
sel_bundle.save(TMP / "selected.joblib")

# ---- quality-flag subsample analysis on validation+test (every 10th window)
quality_stats = {}
for rid in SPLIT["validation"] + SPLIT["test"]:
    rec = recordings[rid]
    data, _ = preprocess(rec.data, rec.sfreq, sel_bundle.preprocess_config)
    ds = datasets[rid]
    flagged = total = flagged_pos = total_pos = 0
    for i in range(0, len(ds.y), 10):
        first = int(round(ds.starts[i] * rec.sfreq)); last = int(round(ds.ends[i] * rec.sfreq))
        q = signal_quality(data[:, first:last], rec.sfreq, sel_bundle.preprocess_config)
        total += 1; flagged += int(q["status"] == "warning")
        if ds.y[i] == 1:
            total_pos += 1; flagged_pos += int(q["status"] == "warning")
    quality_stats[rid] = {"sampled_windows": total, "flagged": flagged,
                          "flagged_fraction": flagged / total if total else None,
                          "positive_sampled": total_pos, "flagged_positive": flagged_pos}
    print("QUALITY", rid, quality_stats[rid], flush=True)

# ---- §4 personalization: subject chb02, adaptation chb02_16 -> eval chb02_16+
adapt_rid, pers_eval_rid = "chb02_16", "chb02_16+"
pop_scores = sel_bundle.score_features(datasets[adapt_rid].X)
adapt_events = scores_to_events(datasets[adapt_rid].starts, datasets[adapt_rid].ends, pop_scores,
                                EventConfig(threshold=sel_bundle.threshold,
                                            minimum_duration_seconds=float(locked["min_duration_s"]),
                                            merge_gap_seconds=float(locked["merge_gap_s"])))
feedback = []
for ev in adapt_events:
    overlaps = any(ev["start_time"] < b and a < ev["end_time"] for a, b in recordings[adapt_rid].seizures)
    feedback.append({"recording_id": adapt_rid, "start": ev["start_time"], "end": ev["end_time"],
                     "label": 1 if overlaps else 0, "weight": 0.35, "source": "simulated_annotation"})
print("SIMULATED feedback (from reference annotations, NOT patient responses):", feedback, flush=True)

adapt_records = {adapt_rid: {"id": adapt_rid, "subject_id": "chb02", "chronological_index": 16}}
eval_record = {"id": pers_eval_rid, "subject_id": "chb02", "chronological_index": 17}
evidence = validate_experiment_partitions(
    baseline_training_config=sel_bundle.training_config,
    evaluation_recording=eval_record, adaptation_recordings=adapt_records,
    feedback=feedback, evaluation_kind="final_held_out_cross_subject")

cache_ds = sampled_cache[selected_algo]
base_X, base_y = _representative_baseline(cache_ds, SEED)
weak_X, weak_y, weak_w = [], [], []
for item in feedback:
    idx = _event_rows(datasets[adapt_rid], item["start"], item["end"])
    if len(idx):
        weak_X.append(datasets[adapt_rid].X[idx]); weak_y.extend([item["label"]] * len(idx)); weak_w.extend([0.35] * len(idx))
X = np.vstack([base_X, *weak_X]); y = np.concatenate([base_y, np.asarray(weak_y, dtype=np.int64)])
w = np.concatenate([np.ones(len(base_y)), np.asarray(weak_w, dtype=float)])
pipeline = fit_pipeline(X, y, selected_algo, SEED, sample_weight=w)
candidate = copy.deepcopy(sel_bundle)
candidate.pipeline = pipeline; candidate.model_id = "chbmit-personalized-chb02-v1"; candidate.kind = "personalized"
candidate.training_config = {**candidate.training_config,
    "parent_model_id": f"chbexp-{selected_algo}", "partition_validation": evidence,
    "evaluation_kind": "final_held_out_cross_subject",
    "simulated_feedback": feedback,
    "baseline_representative_windows": len(base_y), "weak_supervision_windows": len(weak_y)}
candidate.save(TMP / "personalized.joblib")

pers_results = {}
for rid in [pers_eval_rid, "chb02_19"]:
    rec = recordings[rid]
    out = {}
    for name, mdl in [("baseline", sel_bundle), ("personalized", candidate)]:
        m, matrix, ev = evaluate_model(mdl, datasets[rid], rec.seizures, rec.duration, EVAL_CFG)
        out[name] = {"metrics": m, "confusion_matrix": matrix, "n_predicted_events": len(ev)}
    pers_results[rid] = out
    print("PERSONALIZATION", rid, "base sens", out["baseline"]["metrics"]["event_sensitivity"], "pers sens", out["personalized"]["metrics"]["event_sensitivity"],
          "base FA/h", out["baseline"]["metrics"]["false_alarms_per_hour"], "pers FA/h", out["personalized"]["metrics"]["false_alarms_per_hour"], flush=True)

evidence_out = {
    "experiment": "Expanded CHB-MIT v1.0.0: train/val/test subject split, validation-only tuning, locked final test; LOSO-style personalization on chb02.",
    "split": SPLIT,
    "physical_subject_notes": "chb21 excluded (same person as chb01 in CHB-MIT documentation, no seizures in its summaries); chb04/chb06/chb10 headers include extra non-EEG channels, common 18 bipolar channels resolve in all files at 256 Hz.",
    "feature_config": FC.as_dict(),
    "recordings": timings,
    "validation_best_by_algorithm": best,
    "validation_grid": grid_results,
    "selected_algorithm": selected_algo,
    "locked_config": locked,
    "final_test_selected_model": test_results,
    "quality_flag_subsample": quality_stats,
    "personalization": {
        "subject": "chb02", "adaptation_recording": adapt_rid, "evaluation_recordings": [pers_eval_rid, "chb02_19"],
        "feedback_source": "simulated_annotation (derived from independent research reference annotations; NOT genuine patient responses)",
        "feedback": feedback, "partition_validation": evidence, "results": pers_results,
        "note": "chb02_16+ is the immediate continuation segment of chb02_16, so the primary personalization gap is small; chb02_19 is a later secondary evaluation.",
    },
    "total_seconds": round(time.time() - t_start, 1),
}
out_path = _WS / "artifacts" / "chbmit_expanded.json"
out_path.write_text(json.dumps(evidence_out, indent=2, default=str))
print("WROTE", out_path, "total", evidence_out["total_seconds"], "s")
