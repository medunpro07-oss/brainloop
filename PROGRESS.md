# PROGRESS.md

Last updated: 2026-12-10 (MONARCH LUXE presentation pass)

## Current status

**BrainLoop v1.0.0 — MONARCH LUXE presentation release.** Premium dark
clinical-intelligence UI (collapsible sidebar, unified SVG icons/logo/favicon,
all six workspaces refined, mobile-fixed), GitHub-ready repo (setup script,
screenshots, third-party notices, hygiene fixes). Scientific backend unchanged
from CORTEX FINAL. Hackathon-demo GO; clinical NO-GO. Evidence in
`TEST_REPORT.md` (MONARCH section); audit map in `AUDIT_RESOLUTION.md`.

Git checkpoints: `a5c0a6d` v0.1 SYNAPSE → `2dec069` BL-002 → `2d97b1f`
BL-001/004/005/006/009 → `1427b3b` BL-003/010 → `8386d0b` BL-007/008 →
`0032c42` primary-endpoint gate + expanded evidence → v1.0 release commit.

## Completed in CORTEX

- [x] Baseline preserved (git checkpoint, 29 tests) before code changes.
- [x] BL-002 streaming tracker rewritten (incremental, batch-equivalent).
- [x] BL-001 centralized partition validation + audit-reproduction regression (400, no writes).
- [x] BL-004 subject-filtered, clinician-authoritative feedback; uncertain excluded.
- [x] BL-005 predeclared promotion gate on the primary recording (synthetic passes;
      real chb02 candidate fails FA/h 8→13 and stays `candidate`).
- [x] BL-006 content/annotation/config-hashed, verified feature caches.
- [x] BL-003 safety routing (ongoing-seizure + medication-action patterns, no geo assumptions).
- [x] BL-010 NIM explicit opt-in, no raw question sent, numeric grounding validation, deterministic fallback.
- [x] BL-007 attribution basis labels; BL-008 strict/duplicate/emission-latency/prevalence metrics;
      HistGradientBoosting added to `fit_pipeline`.
- [x] BL-009 conflict-tolerant event/evaluation upserts (24-thread test).
- [x] Expanded CHB-MIT: 7 subjects / 15 recordings SHA-verified; train chb01+chb04+chb05,
      validation chb03+chb06, test chb02+chb10 (chb21 excluded — same person as chb01).
      LR selected on validation only (F1 0.333); locked final test reported honestly
      (sens. 1.000, precision 0.11–0.20, FA/h 6–15). Scripts in `scripts/`.
- [x] Real-data personalization experiment (chb02, simulated annotation feedback):
      primary endpoint worsened → gate rejected promotion; negative result retained.
- [x] Clean-restart synthetic demo re-executed with gate; CHB registration re-run.
- [x] Docs: README, TEST_REPORT, SCIENTIFIC_METHODS, MODEL_CARD, DATASET_MANIFEST,
      LIMITATIONS, AUDIT_RESOLUTION, DEMO_GUIDE, HACKATHON_PITCH, PROGRESS.
- [x] Final verification: 67 pytest passed, frontend production build, browser smoke,
      source-only release ZIP verified (see TEST_REPORT §5 and release notes).

## Resume notes for the next engineer

- Read `MISSION.md`, then `AUDIT_RESOLUTION.md` before touching evaluation/promotion code —
  partition validation and the primary-recording gate exist because of reproduced leakage.
- Keep `sqlalchemy>=2.0,<2.1` on this host (Application Control blocks 2.1 `.pyd` files);
  use `python -m pip`.
- Runtime state (DB, caches, artifacts, `data/real` EDFs) is git-ignored; the release ZIP
  is source+evidence only. Rebuild demo state with `brainloop seed-demo` (+
  `scripts/register_chbmit_expanded.py` for real data if EDFs are present).
- Never present synthetic metrics, simulated feedback, or quality flags as clinical evidence.
- Frontend: design tokens live in `frontend/src/app/globals.css` (`--surface`, `--accent`, …);
  shared primitives in `components/ui.tsx`, icons in `components/icons.tsx`, logo in
  `components/Logo.tsx` + `app/icon.svg`. Keep selects `min-w-0` (mobile overflow) and the
  research-only banner visible. Screenshots: regenerate via headless Chrome against
  `scripts/start.ps1` servers into `docs/screenshots/`.
