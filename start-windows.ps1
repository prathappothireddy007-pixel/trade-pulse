# TradePulse Pro — Windows Local Startup Script
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting TradePulse Pro Backend (FastAPI on port 8000)..." -ForegroundColor Cyan
$BackendPy = Join-Path $Root "backend\.venv\Scripts\python.exe"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$Root\backend'; & '$BackendPy' -m uvicorn app.main:app --host 127.0.0.1 --port 8000"

Write-Host "Starting TradePulse Pro Frontend (Vite on port 5173)..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$Root\frontend'; npm run dev"

Write-Host "TradePulse Pro is starting!" -ForegroundColor Yellow
Write-Host "Open http://localhost:5173 in your browser."
