"""Register expanded CHB-MIT recordings/models/evaluations into the app DB.

Prerequisites: run scripts/chb_expanded_experiment.py first (produces
artifacts/chbmit_expanded.json and model artifacts), with the EDFs present
under data/real/chbmit (see DATASET_MANIFEST.md for acquisition).
Idempotent: recordings/models/evaluations upsert by identity.
"""
import sys, shutil, json
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
from brainloop.config import get_settings
from brainloop.persistence.db import SessionLocal, init_database
from brainloop.persistence.repository import Repository
from brainloop.eeg.dataset import prepare_recording
from brainloop.modeling.baseline import ModelBundle
from brainloop.modeling.adaptation import model_record_values

settings = get_settings(); settings.ensure_directories(); init_database()
repo = Repository(SessionLocal)
root = Path(settings.data_dir) / "real" / "chbmit"
evidence = json.loads((settings.artifact_dir / "chbmit_expanded.json").read_text())

ORDER = ["chb01_01","chb01_03","chb01_15","chb02_01","chb02_16","chb02_16+","chb02_19",
         "chb03_01","chb03_02","chb04_01","chb04_05","chb05_06","chb05_13","chb06_01","chb10_01"]
ROLE = {}
for rid in evidence["split"]["train"]: ROLE[rid] = "train"
for rid in evidence["split"]["validation"]: ROLE[rid] = "validation"
for rid in evidence["split"]["test"]: ROLE[rid] = "test"
SUBJ = {"chb01_01":"chb01","chb01_03":"chb01","chb01_15":"chb01","chb02_01":"chb02","chb02_16":"chb02","chb02_16+":"chb02","chb02_19":"chb02",
        "chb03_01":"chb03","chb03_02":"chb03","chb04_01":"chb04","chb04_05":"chb04","chb05_06":"chb05","chb05_13":"chb05","chb06_01":"chb06","chb10_01":"chb10"}
for idx, rid in enumerate(ORDER):
    rec = prepare_recording(root, rid)
    edf_path = root / SUBJ[rid] / f"{rid}.edf"
    repo.save_recording(rec, str(edf_path.resolve()), idx, ROLE[rid], "chbmit-exp", storage_format="chbmit")
    print("recording", rid, ROLE[rid], "idx", idx, flush=True)

models_dir = settings.artifact_dir / "models"
tmp = settings.artifact_dir / "chbexp_tmp"
sel_id = "chbmit-exp-logistic-v1"
dst_model = models_dir / f"{sel_id}.joblib"
dst_cache = models_dir / f"{sel_id}_training.npz"
# Prefer already-registered artifacts in artifacts/models; fall back to the
# experiment temp dir on a fresh reproduction run.
if not dst_model.exists():
    shutil.copyfile(tmp / "selected.joblib", dst_model)
if not dst_cache.exists():
    shutil.copyfile(tmp / "logistic_regression_cache.npz", dst_cache)
sel_bundle = ModelBundle.load(dst_model)
sel_bundle.model_id = sel_id
sel_bundle.save(dst_model)
repo.save_model(model_record_values(sel_bundle, dst_model, dst_cache, "active"), preserve_existing_status=False)
repo.activity("model_training", "Expanded CHB-MIT selected baseline registered (validation-selected logistic regression, locked config); see artifacts/chbmit_expanded.json", {"model_id": sel_id})

pers_id = "chbmit-personalized-chb02-v1"
pers_dst = models_dir / f"{pers_id}.joblib"
if not pers_dst.exists():
    shutil.copyfile(tmp / "personalized.joblib", pers_dst)
pers_bundle = ModelBundle.load(pers_dst)
repo.save_model(model_record_values(pers_bundle, pers_dst, None, "candidate", parent_id=sel_id), preserve_existing_status=False)
repo.activity("model_training", "CHB-MIT personalized candidate for chb02 registered (simulated annotation feedback; promotion gate applies)", {"model_id": pers_id})

locked = evidence["locked_config"]
eval_config = {"evaluation_kind": "final_held_out_cross_subject",
               "locked_from_validation": locked,
               "event_score_threshold": sel_bundle.threshold,
               "reference_annotations": "Independent CHB-MIT research annotations",
               "adaptation_data_in_evaluation": False}
for rid, res in evidence["final_test_selected_model"].items():
    repo.record_evaluation({"model_version_id": sel_id, "recording_id": rid,
                            "partition": "final_held_out_cross_subject_research",
                            "metrics": res["metrics"], "confusion_matrix": res["confusion_matrix"],
                            "evaluation_config": eval_config})
for rid, rr in evidence["personalization"]["results"].items():
    repo.record_evaluation({"model_version_id": pers_id, "recording_id": rid,
                            "partition": "final_held_out_cross_subject_research",
                            "metrics": rr["personalized"]["metrics"], "confusion_matrix": rr["personalized"]["confusion_matrix"],
                            "evaluation_config": {**eval_config, "partition_validation": evidence["personalization"]["partition_validation"]}})
repo.activity("model_evaluation", "Expanded CHB-MIT final test + personalization evaluations recorded", {"selected": sel_id, "candidate": pers_id})
gate = repo.promotion_gate(pers_id)
print("GATE:", json.dumps(gate, indent=2, default=str)[:2000])
print("models chbmit-exp:", [(m["id"], m["kind"], m["status"]) for m in repo.models("chbmit-exp")])
print("recordings chbmit-exp:", len(repo.recordings("chbmit-exp")))
