# Company Digital Archive and Document Management System (CDADMS)

Internal offline-capable web application for digitizing, classifying, OCR processing (English & Amharic), searching, and managing historical company documents (2001–2019+ E.C.).

## Stack
- **Frontend**: Next.js (App Router), React, TypeScript, Tailwind CSS, self-hosted PDF.js (`public/pdfjs/`), bundled `Noto Sans` & `Noto Sans Ethiopic` fonts
- **Backend**: Python 3.11+, FastAPI, SQLAlchemy 2.0, Alembic, Psycopg 3
- **Database**: PostgreSQL 18+ (`pg_trgm` + GIN full-text search)
- **OCR & Document Processing**: Tesseract OCR (`eng` + `amh`), PyMuPDF, Pillow, OpenCV

## Windows Prerequisites Installation

1. **Install Python 3.12** (if not installed):
   ```powershell
   winget install -e --id Python.Python.3.12
   ```
   *(Close and reopen PowerShell after installation so `python` is on `PATH`.)*

2. **Install Tesseract OCR + Amharic (`amh.traineddata`)**:
   ```powershell
   winget install -e --id UB-Mannheim.TesseractOCR
   ```
   Ensure `eng.traineddata` and `amh.traineddata` exist in `C:\Program Files\Tesseract-OCR\tessdata\`. If `amh.traineddata` was not selected during install, download it from `https://github.com/tesseract-ocr/tessdata_fast/raw/main/amh.traineddata` into `C:\Program Files\Tesseract-OCR\tessdata\amh.traineddata`.

3. **Initialize PostgreSQL 18 Database**:
   ```powershell
   psql -U postgres -f scripts\init_db.sql
   ```

## Backend & Frontend Setup

Run the automated setup script or execute step-by-step:

```powershell
# Automated setup
powershell -ExecutionPolicy Bypass -File scripts\setup_windows.ps1
```

Or step-by-step:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
# Edit backend\.env with your PostgreSQL password
alembic upgrade head
python -m app.db.seed
```

Default seeded IT Administrator account:
- Username: `admin`
- Initial password: `Admin@2019EC` (forced password change on first login)

## Running Locally / On LAN

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start_lan.ps1
```

Or run each service in its own terminal:
1. **API**: `cd backend; .\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000`
2. **OCR Worker**: `cd backend; .\.venv\Scripts\python.exe -m app.workers.ocr_worker`
3. **Web UI**: `cd frontend; npm run start -- -H 0.0.0.0 -p 3000`

## Automated 3-2-1 Backup CLI

```powershell
cd backend
.\.venv\Scripts\python.exe ..\scripts\backup_cli.py --type full --verify
```

## Running Tests

```powershell
# Create test database once:
psql -U postgres -c "CREATE DATABASE cdadms_test;"
psql -U postgres -d cdadms_test -c "CREATE EXTENSION IF NOT EXISTS pg_trgm;"

# Run Pytest suite:
cd backend
.\.venv\Scripts\pytest.exe -v
```
