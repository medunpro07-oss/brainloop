# Contributing to BrainLoop

Read [The Field Guide](docs/FIELD_GUIDE.md) and the [research limitations](LIMITATIONS.md). Use a topic branch and an isolated synthetic database. Report the recording, model version, configuration and expected behavior when describing a research discrepancy. Preserve evidence from failed experiments.

## Local verification

```powershell
.\scripts\setup.ps1
.\.venv\Scripts\python.exe -m pytest -q
Set-Location frontend
.\node_modules\.bin\tsc.cmd --noEmit --incremental false
npm.cmd run build
```

Run tests with separate artifact, data and SQLite paths when you already have research artifacts in the workspace. A test uses the global artifact directory while training a synthetic candidate. To edit the in-app guide, update [FIELD_GUIDE.md](docs/FIELD_GUIDE.md) and rebuild. Avoid uploading data, local model files or secrets in issue reports. Include data-license and split provenance when proposing additional evaluation.

The project’s source rights and third-party terms are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Ask the repository owner about access and redistribution rights.
