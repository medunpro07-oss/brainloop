# THIRD_PARTY_NOTICES.md — attribution and licensing

**Project license:** none selected yet. BrainLoop is distributed for the
hackathon as-is with all rights reserved by its authors until the founders
choose a license. Do not redistribute without permission. (This file records
third-party components and data so a future license decision is informed;
it is not legal advice.)

## Research data and paper

| Source | Use in BrainLoop | License / terms |
|---|---|---|
| CHB-MIT Scalp EEG Database v1.0.0 (PhysioNet, DOI 10.13026/C2K01R) | Selective subset of 15 EDFs + summaries/checksums (`data/real/chbmit`, git-ignored; manifest in `artifacts/chbmit_manifest.json`) | Open Data Commons Attribution License v1.0 (ODC-By 1.0). Citation: Guttag, J. (2010). CHB-MIT Scalp EEG Database (version 1.0.0). PhysioNet. https://doi.org/10.13026/C2K01R |
| Goldblum et al., *Nature Medicine* (2026), DOI 10.1038/s41591-026-04680-4 | Architectural inspiration only; no text, figures, or code reproduced | Article CC BY-NC-ND 4.0 |
| Pioneer project repositories (penn-cnt/Pioneer-*) | **No code copied.** Current repository license (Penn Academic Software License Agreement) is restrictive despite the article's GPLv3 statement — see `MISSION.md` | Not used |
| Pioneer Pennsieve dataset | Not downloaded | — |

## Software dependencies (see requirements.txt / frontend/package-lock.json for exact versions)

| Component | Purpose | License (summary) |
|---|---|---|
| MNE-Python | EDF ingestion | BSD-3-Clause |
| NumPy / SciPy | Signal processing, features | BSD-3-Clause |
| scikit-learn | Logistic regression, random forest, histogram gradient boosting | BSD-3-Clause |
| FastAPI / Starlette / Uvicorn | API + WebSocket server | MIT / BSD-3-Clause |
| SQLAlchemy | SQLite persistence | MIT |
| Pydantic / pydantic-settings | Config + request schemas | MIT |
| joblib / httpx | Model artifacts / optional NIM HTTP client | BSD-3-Clause / BSD-3-Clause |
| Next.js / React / ReactDOM | Frontend framework/UI | MIT |
| Marked | Build-time rendering of the repository Field Guide | MIT |
| Tailwind CSS (+ PostCSS plugin) | Styling | MIT |
| Geist | Locally served interface font | SIL Open Font License 1.1, bundled in `frontend/public/fonts/OFL.txt` |
| TypeScript + @types/* | Frontend types/toolchain | Apache-2.0 (TypeScript) / MIT (@types) |
| pytest / pytest-asyncio | Backend tests | MIT / Apache-2.0 |

All permissive licenses above require retaining copyright/license notices in
redistributions; consult each upstream LICENSE file before publishing.
Runtime state that must **not** be redistributed: raw CHB-MIT EDFs beyond
the manifest's terms, trained model artifacts tied to local paths, the
SQLite database, `.env` secrets, `.venv`, and `node_modules`.
