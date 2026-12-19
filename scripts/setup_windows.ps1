# CDADMS Windows Offline / LAN Setup Script
# Run from the repository root in PowerShell after installing Python 3.11+, Node.js, PostgreSQL, and Tesseract OCR.

$ErrorActionPreference = "Stop"

Write-Host "=== Checking Prerequisites ==="
foreach ($cmd in @("python", "node", "npm", "psql", "tesseract")) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
        Write-Warning "$cmd was not found on PATH."
    } else {
        Write-Host "Found $cmd : $((Get-Command $cmd).Source)"
    }
}

Write-Host "=== Setting up Backend Virtual Environment ==="
Set-Location "$PSScriptRoot\..\backend"
if (-not (Test-Path ".venv")) {
    python -m venv .venv
}
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\pip.exe install -r requirements.txt

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "Created backend\.env from .env.example (update DATABASE_URL password before continuing)."
}

Write-Host "=== Running Alembic Migrations & Seed ==="
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.db.seed

Write-Host "=== Building Frontend for Production ==="
Set-Location "$PSScriptRoot\..\frontend"
if (-not (Test-Path "node_modules")) {
    npm install
}
npm run build

Write-Host "CDADMS setup completed. Use scripts\start_lan.ps1 to start API, OCR worker, and Web UI."
