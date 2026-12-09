# BrainLoop one-time setup (Windows): create venv, install deps, build frontend, seed demo.
# Idempotent: safe to re-run. Does not start servers (use scripts\start.ps1 for that).
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Find-Python {
  # Locate a Python >= 3.11 without probing uninstalled versions:
  # probing `py -3.x` for missing runtimes writes to stderr, which PowerShell 5.1
  # turns into a terminating error under $ErrorActionPreference=Stop.
  $old = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $python = Get-Command python -ErrorAction SilentlyContinue
    if ($python) {
      $v = & python -c "import sys; print(sys.version_info.major*100+sys.version_info.minor)" 2>$null
      if ($LASTEXITCODE -eq 0 -and $v -and [int]$v -ge 311) { return @("python") }
    }
    $py = Get-Command py -ErrorAction SilentlyContinue
    if ($py) {
      $list = (& py -0p 2>$null) -join "`n"
      foreach ($pref in @("3.12", "3.13", "3.11", "3.14", "3.15")) {
        foreach ($line in ($list -split "`n")) {
          if ($line -match [regex]::Escape($pref)) {
            $path = ($line.Trim() -split "\s+")[-1]
            if ($path -and (Test-Path $path)) { return @($path) }
          }
        }
      }
    }
  } finally { $ErrorActionPreference = $old }
  throw "No Python 3.11+ found. Install Python from python.org (tick 'Add to PATH') and re-run."
}

$venvPy = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path $venvPy)) {
  $pyCmd = Find-Python
  Write-Host "Creating virtual environment with: $($pyCmd -join ' ')"
  & @pyCmd -m venv (Join-Path $root ".venv")
  if ($LASTEXITCODE -ne 0) { throw "venv creation failed" }
}

Write-Host "Installing Python dependencies (pinned in requirements.txt)..."
& $venvPy -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) { throw "pip upgrade failed (note: use 'python -m pip'; the venv pip.exe shim is blocked by Application Control on some hosts)" }
& $venvPy -m pip install -r (Join-Path $root "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "pip install failed" }

Write-Host "Installing frontend dependencies (npm ci from package-lock.json)..."
Push-Location (Join-Path $root "frontend")
try {
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw "Node.js 20+ with npm is required (see nodejs.org)." }
  npm ci
  if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
  Write-Host "Building frontend (production)..."
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "frontend build failed" }
} finally { Pop-Location }

Write-Host "Seeding synthetic demonstration (recordings + baseline + adaptation replay)..."
$env:PYTHONPATH = Join-Path $root "backend"
& $venvPy -m brainloop.cli seed-demo
if ($LASTEXITCODE -ne 0) { throw "seed-demo failed" }

Write-Host ""
Write-Host "Setup complete. Start the app with:  .\scripts\start.ps1"
Write-Host "Then open http://127.0.0.1:3000"
