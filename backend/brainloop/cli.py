"""BrainLoop command-line entry point (`brainloop` console script)."""
from __future__ import annotations

import argparse
import json
import sys

from .config import get_settings


def _repo():
    from .persistence.db import SessionLocal, init_database
    from .persistence.repository import Repository

    init_database()
    return Repository(SessionLocal)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="brainloop", description="BrainLoop research prototype (not for clinical use)")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("init-db", help="Create database tables")
    sub.add_parser("seed-demo", help="Seed synthetic recordings + baseline + adaptation replay (idempotent)")
    sub.add_parser("train-baseline", help="Train synthetic baseline if missing")
    p = sub.add_parser("replay", help="Replay a recording and persist candidate events")
    p.add_argument("recording_id")
    p.add_argument("--model-id", default=None)
    p = sub.add_parser("demo-feedback", help="Apply guided demonstration feedback (synthetic recordings only)")
    p.add_argument("--recording-id", default="synthetic_demo_adaptation")

    p = sub.add_parser("train-personalized", help="Train + evaluate a personalized candidate on an untouched future recording")
    p.add_argument("--baseline-id", default="baseline-synthetic-demo-v1")
    p.add_argument("--evaluation-recording-id", default="synthetic_demo_evaluation")
    p.add_argument("--evaluation-kind", default="final_held_out_cross_subject",
                   choices=["final_held_out_cross_subject", "longitudinal_within_subject", "development_validation"])

    p = sub.add_parser("promotion-gate", help="Print the BL-005 promotion gate report for a model")
    p.add_argument("model_id")

    p = sub.add_parser("promote", help="Promote a model version (personalized models must be evaluated first)")
    p.add_argument("model_id")
    p.add_argument("--reason", default="cli_promotion")

    sub.add_parser("status", help="Print statistics JSON")

    p = sub.add_parser("serve", help="Run the API server")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8000)

    args = parser.parse_args(argv)
    settings = get_settings()

    # serve does not need DB seeding here; uvicorn lifespan handles it.
    if args.command == "serve":
        import uvicorn

        uvicorn.run("brainloop.api.app:create_app", factory=True, host=args.host, port=args.port)
        return 0

    repo = _repo()

    if args.command == "init-db":
        print(json.dumps({"status": "ok", "database": settings.database_url}, indent=2))
    elif args.command == "seed-demo":
        from .services.demo import seed_demo

        print(json.dumps(seed_demo(repo, settings), indent=2, default=str))
    elif args.command == "train-baseline":
        from .services.demo import ensure_synthetic_recordings, train_synthetic_baseline

        ensure_synthetic_recordings(repo, settings)
        print(json.dumps(train_synthetic_baseline(repo, settings), indent=2, default=str))
    elif args.command == "replay":
        from .services.replay import replay_recording

        summary = replay_recording(repo, args.recording_id, model_id=args.model_id)
        print(json.dumps({k: v for k, v in summary.items() if k != "frames"}, indent=2, default=str))
    elif args.command == "demo-feedback":
        from .services.demo import apply_demonstration_feedback

        print(json.dumps(apply_demonstration_feedback(repo, args.recording_id), indent=2, default=str))
    elif args.command == "train-personalized":
        from .modeling.adaptation import train_and_evaluate_personalized

        result = train_and_evaluate_personalized(repo, args.baseline_id, args.evaluation_recording_id, seed=settings.random_seed, evaluation_kind=args.evaluation_kind)
        print(json.dumps({
            "candidate_model_id": result["candidate_model_id"],
            "promoted": result["promoted"],
            "baseline_metrics": result["baseline"]["metrics"],
            "personalized_metrics": result["personalized"]["metrics"],
        }, indent=2, default=str))
    elif args.command == "promotion-gate":
        print(json.dumps(repo.promotion_gate(args.model_id), indent=2, default=str))
    elif args.command == "promote":
        print(json.dumps(repo.promote_model(args.model_id, args.reason), indent=2, default=str))
    elif args.command == "status":
        print(json.dumps(repo.statistics(), indent=2, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
