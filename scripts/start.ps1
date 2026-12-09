# Start BrainLoop backend + frontend (development servers).
# Backend auto-seeds the synthetic demo on first startup if the DB is empty.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$env:PYTHONPATH = Join-Path $root "backend"

Write-Host "Starting API on http://127.0.0.1:8000 ..."
Start-Process -FilePath (Join-Path $root ".venv\Scripts\python.exe") `
  -ArgumentList "-m", "uvicorn", "brainloop.api.app:app", "--host", "127.0.0.1", "--port", "8000" `
  -WorkingDirectory $root

Write-Host "Starting frontend on http://127.0.0.1:3000 ... (run 'npm install' + 'npm run build' in frontend\ first, or use 'npm run dev')"
Start-Process -FilePath "npm.cmd" -ArgumentList "run", "start", "--", "--port", "3000", "--hostname", "127.0.0.1" `
  -WorkingDirectory (Join-Path $root "frontend")

Write-Host "Open http://127.0.0.1:3000 in a browser. Research prototype only - not a medical device."
