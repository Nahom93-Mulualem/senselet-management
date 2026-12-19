import hashlib
import shutil
import subprocess
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import BackupRecord, BackupStatus, BackupType


def _compute_sha256(file_path: Path) -> str:
    digest = hashlib.sha256()
    with file_path.open("rb") as fh:
        while chunk := fh.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _resolve_pg_tool(tool_name: str) -> str | None:
    """Locate pg_dump / pg_restore from config, PATH, or PostgreSQL 18 default Windows install."""
    settings = get_settings()
    exe_name = f"{tool_name}.exe" if Path("C:/").exists() else tool_name

    if settings.PG_BIN_DIR:
        candidate = Path(settings.PG_BIN_DIR) / exe_name
        if candidate.is_file():
            return str(candidate)

    on_path = shutil.which(tool_name)
    if on_path:
        return on_path

    for ver in ("18", "17", "16", "15"):
        win_path = Path(rf"C:\Program Files\PostgreSQL\{ver}\bin\{exe_name}")
        if win_path.is_file():
            return str(win_path)
    return None


def _pg_env_and_args(database_url: str) -> tuple[dict[str, str], list[str], str]:
    """Parse SQLAlchemy PostgreSQL URL into pg_dump/pg_restore connection args + PGPASSWORD."""
    import os

    clean_url = database_url.replace("postgresql+psycopg://", "postgresql://")
    parsed = urlparse(clean_url)
    env = os.environ.copy()
    if parsed.password:
        env["PGPASSWORD"] = parsed.password

    args: list[str] = []
    if parsed.hostname:
        args.extend(["-h", parsed.hostname])
    if parsed.port:
        args.extend(["-p", str(parsed.port)])
    if parsed.username:
        args.extend(["-U", parsed.username])

    dbname = parsed.path.lstrip("/") or "cdadms"
    return env, args, dbname


def _dump_database(target_file: Path) -> None:
    pg_dump = _resolve_pg_tool("pg_dump")
    if not pg_dump:
        raise RuntimeError(
            "pg_dump executable not found. Add PostgreSQL bin directory to PATH or set PG_BIN_DIR."
        )

    settings = get_settings()
    env, conn_args, dbname = _pg_env_and_args(settings.DATABASE_URL)
    cmd = [pg_dump, *conn_args, "-F", "c", "-f", str(target_file), dbname]
    result = subprocess.run(cmd, env=env, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise RuntimeError(f"pg_dump failed: {result.stderr.strip() or result.stdout.strip()}")


def _archive_originals(target_zip: Path) -> None:
    settings = get_settings()
    originals_dir = settings.STORAGE_ROOT / "originals"
    originals_dir.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(target_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in originals_dir.rglob("*"):
            if file_path.is_file() and file_path.name != ".gitkeep":
                arcname = file_path.relative_to(settings.STORAGE_ROOT).as_posix()
                zf.write(file_path, arcname=arcname)


def create_backup(
    db: Session,
    *,
    backup_type: BackupType,
    storage_tier: str,
    initiated_by,
    notes: str | None = None,
) -> BackupRecord:
    """Create a database, file-storage, or full backup artifact with SHA-256 checksum."""
    settings = get_settings()
    backups_dir = settings.STORAGE_ROOT / "backups"
    backups_dir.mkdir(parents=True, exist_ok=True)

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    artifact_name = f"cdadms_{backup_type.value}_{stamp}.zip"
    if backup_type == BackupType.DATABASE:
        artifact_name = f"cdadms_db_{stamp}.dump"

    artifact_path = backups_dir / artifact_name
    record = BackupRecord(
        backup_type=backup_type,
        storage_tier=storage_tier,
        file_path=f"backups/{artifact_name}",
        status=BackupStatus.IN_PROGRESS,
        initiated_by=initiated_by,
        notes=notes,
    )
    db.add(record)
    db.flush()

    try:
        if backup_type == BackupType.DATABASE:
            _dump_database(artifact_path)
        elif backup_type == BackupType.FILES:
            _archive_originals(artifact_path)
        else:
            staging_dir = settings.STORAGE_ROOT / "staging" / f"full_{stamp}"
            staging_dir.mkdir(parents=True, exist_ok=True)
            try:
                db_dump = staging_dir / "database.dump"
                files_zip = staging_dir / "files.zip"
                _dump_database(db_dump)
                _archive_originals(files_zip)
                with zipfile.ZipFile(artifact_path, "w", compression=zipfile.ZIP_STORED) as zf:
                    zf.write(db_dump, arcname="database.dump")
                    zf.write(files_zip, arcname="files.zip")
            finally:
                shutil.rmtree(staging_dir, ignore_errors=True)

        record.size_bytes = artifact_path.stat().st_size
        record.checksum = _compute_sha256(artifact_path)
        record.status = BackupStatus.COMPLETED

        # Replicate to secondary NAS directory if configured (3-2-1 strategy)
        if settings.BACKUP_SECONDARY_DIR:
            sec_dir = Path(settings.BACKUP_SECONDARY_DIR)
            sec_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(artifact_path, sec_dir / artifact_name)
    except Exception as exc:
        record.status = BackupStatus.FAILED
        record.notes = f"{notes + ' | ' if notes else ''}Error: {str(exc)[:500]}"

    return record


def verify_backup_integrity(record: BackupRecord) -> tuple[bool, str]:
    """Recompute SHA-256 and validate archive/dump integrity."""
    settings = get_settings()
    abs_path = (settings.STORAGE_ROOT / record.file_path).resolve()
    if not abs_path.is_file():
        return False, "Backup file is missing from storage."

    actual_hash = _compute_sha256(abs_path)
    if record.checksum and actual_hash != record.checksum:
        return False, "SHA-256 checksum mismatch: backup file may be corrupted or modified."

    if abs_path.suffix == ".zip":
        try:
            with zipfile.ZipFile(abs_path, "r") as zf:
                bad_entry = zf.testzip()
                if bad_entry is not None:
                    return False, f"Corrupted zip entry detected: {bad_entry}"
        except zipfile.BadZipFile as exc:
            return False, f"Invalid zip archive: {exc}"
    elif abs_path.suffix == ".dump":
        pg_restore = _resolve_pg_tool("pg_restore")
        if pg_restore:
            res = subprocess.run([pg_restore, "--list", str(abs_path)], capture_output=True, text=True)
            if res.returncode != 0:
                return False, f"pg_restore validation failed: {res.stderr.strip()}"

    record.status = BackupStatus.VERIFIED
    record.verified_at = datetime.now(timezone.utc)
    return True, "Backup integrity verified."


def restore_backup_artifact(record: BackupRecord, target_storage_root: Path | None = None) -> str:
    """Verify backup integrity and restore document files and/or PostgreSQL database."""
    ok, msg = verify_backup_integrity(record)
    if not ok:
        raise HTTPException(status_code=400, detail=f"Restore aborted: {msg}")

    settings = get_settings()
    abs_path = (settings.STORAGE_ROOT / record.file_path).resolve()
    restore_root = target_storage_root or settings.STORAGE_ROOT

    if record.backup_type == BackupType.FILES:
        with zipfile.ZipFile(abs_path, "r") as zf:
            _safe_extract_zip(zf, restore_root)
    elif record.backup_type == BackupType.DATABASE:
        _restore_database(abs_path)
    else:
        staging_dir = settings.STORAGE_ROOT / "staging" / f"restore_{record.id.hex[:8]}"
        staging_dir.mkdir(parents=True, exist_ok=True)
        try:
            with zipfile.ZipFile(abs_path, "r") as zf:
                _safe_extract_zip(zf, staging_dir)
            files_zip = staging_dir / "files.zip"
            db_dump = staging_dir / "database.dump"
            if files_zip.is_file():
                with zipfile.ZipFile(files_zip, "r") as inner_zf:
                    _safe_extract_zip(inner_zf, restore_root)
            if db_dump.is_file():
                _restore_database(db_dump)
        finally:
            shutil.rmtree(staging_dir, ignore_errors=True)

    record.status = BackupStatus.RESTORED
    return "Backup restored successfully."


def _safe_extract_zip(zf: zipfile.ZipFile, dest_dir: Path) -> None:
    dest_resolved = dest_dir.resolve()
    for member in zf.infolist():
        target = (dest_resolved / member.filename).resolve()
        if dest_resolved not in target.parents and target != dest_resolved:
            raise HTTPException(status_code=400, detail="Unsafe path inside backup archive.")
    zf.extractall(dest_resolved)


def _restore_database(dump_path: Path) -> None:
    pg_restore = _resolve_pg_tool("pg_restore")
    if not pg_restore:
        raise RuntimeError("pg_restore executable not found.")
    settings = get_settings()
    env, conn_args, dbname = _pg_env_and_args(settings.DATABASE_URL)
    cmd = [
        pg_restore,
        *conn_args,
        "--clean",
        "--if-exists",
        "-d",
        dbname,
        str(dump_path),
    ]
    res = subprocess.run(cmd, env=env, capture_output=True, text=True, check=False)
    if res.returncode != 0:
        raise RuntimeError(f"pg_restore failed: {res.stderr.strip() or res.stdout.strip()}")
