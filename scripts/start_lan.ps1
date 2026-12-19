# Start CDADMS services for local network (LAN) operation
# Starts: FastAPI backend (port 8000), PostgreSQL-backed OCR worker, and Next.js server (port 3000)

$Root = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Error "Backend virtual environment not found at $VenvPython. Run scripts\setup_windows.ps1 first."
    exit 1
}

Write-Host "Starting CDADMS FastAPI API on 0.0.0.0:8000..."
Start-Process -FilePath $VenvPython -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000" -WorkingDirectory $BackendDir

Write-Host "Starting CDADMS Background OCR Worker..."
Start-Process -FilePath $VenvPython -ArgumentList "-m", "app.workers.ocr_worker" -WorkingDirectory $BackendDir

Write-Host "Starting CDADMS Next.js Web UI on 0.0.0.0:3000..."
Start-Process -FilePath "npm.cmd" -ArgumentList "run", "start", "--", "-H", "0.0.0.0", "-p", "3000" -WorkingDirectory $FrontendDir

Write-Host "CDADMS services launched. Open http://localhost:3000 or http://<SERVER-LAN-IP>:3000"
