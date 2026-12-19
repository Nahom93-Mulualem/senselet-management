import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import UserContext, require_permission
from app.core.config import get_settings
from app.db.models import BackupRecord, BackupStatus, User
from app.db.session import get_db
from app.schemas.backups import (
    BackupCreateRequest,
    BackupOverviewOut,
    BackupRecordOut,
    BackupRestoreRequest,
)
from app.services.audit import record_audit
from app.services.backup_service import (
    create_backup,
    restore_backup_artifact,
    verify_backup_integrity,
)

router = APIRouter(prefix="/backups", tags=["Backup & Recovery"])


def _to_out(record: BackupRecord, actor_name: str | None) -> BackupRecordOut:
    return BackupRecordOut(
        id=record.id,
        backup_type=record.backup_type,
        storage_tier=record.storage_tier,
        file_path=record.file_path,
        size_bytes=record.size_bytes,
        checksum=record.checksum,
        status=record.status,
        initiated_by=record.initiated_by,
        initiated_by_name=actor_name,
        verified_at=record.verified_at,
        notes=record.notes,
        created_at=record.created_at,
    )


@router.get("", response_model=BackupOverviewOut)
def list_backups(
    ctx: UserContext = Depends(require_permission("backups.manage")),
    db: Session = Depends(get_db),
):
    """List backup history and 3-2-1 strategy status."""
    settings = get_settings()
    rows = db.execute(
        select(BackupRecord, User)
        .outerjoin(User, BackupRecord.initiated_by == User.id)
        .order_by(BackupRecord.created_at.desc())
    ).all()

    records = [_to_out(r, u.full_name if u else "System") for r, u in rows]
    verified = sum(1 for r in records if r.status in (BackupStatus.VERIFIED, BackupStatus.RESTORED))
    failed = sum(1 for r in records if r.status == BackupStatus.FAILED)

    return BackupOverviewOut(
        total_backups=len(records),
        verified_backups=verified,
        failed_backups=failed,
        secondary_nas_configured=bool(settings.BACKUP_SECONDARY_DIR),
        records=records,
    )


@router.post("", response_model=BackupRecordOut, status_code=status.HTTP_201_CREATED)
def run_backup(
    payload: BackupCreateRequest,
    request: Request,
    ctx: UserContext = Depends(require_permission("backups.manage")),
    db: Session = Depends(get_db),
):
    """Execute a database, files, or full backup and record checksum."""
    record = create_backup(
        db,
        backup_type=payload.backup_type,
        storage_tier=payload.storage_tier,
        initiated_by=ctx.user.id,
        notes=payload.notes,
    )
    record_audit(
        db,
        action="BACKUP_RUN",
        entity_type="backup_record",
        user_id=ctx.user.id,
        entity_id=record.id,
        details={
            "backup_type": record.backup_type.value,
            "storage_tier": record.storage_tier,
            "status": record.status.value,
        },
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(record)
    return _to_out(record, ctx.user.full_name)


@router.post("/{backup_id}/verify", response_model=BackupRecordOut)
def verify_backup(
    backup_id: uuid.UUID,
    request: Request,
    ctx: UserContext = Depends(require_permission("backups.manage")),
    db: Session = Depends(get_db),
):
    """Verify backup file SHA-256 checksum and archive/dump readability."""
    record = db.scalar(select(BackupRecord).where(BackupRecord.id == backup_id))
    if not record:
        raise HTTPException(status_code=404, detail="Backup record not found.")

    ok, msg = verify_backup_integrity(record)
    record_audit(
        db,
        action="BACKUP_VERIFIED",
        entity_type="backup_record",
        user_id=ctx.user.id,
        entity_id=record.id,
        details={"verified": ok, "message": msg},
        ip_address=request.client.host if request.client else None,
    )
    if not ok:
        record.status = BackupStatus.FAILED
        db.commit()
        raise HTTPException(status_code=400, detail=msg)

    db.commit()
    db.refresh(record)
    return _to_out(record, ctx.user.full_name)


@router.post("/{backup_id}/restore", status_code=status.HTTP_200_OK)
def restore_backup(
    backup_id: uuid.UUID,
    payload: BackupRestoreRequest,
    request: Request,
    ctx: UserContext = Depends(require_permission("backups.manage")),
    db: Session = Depends(get_db),
):
    """Verify and restore a recorded backup artifact."""
    if not payload.confirm_restore:
        raise HTTPException(
            status_code=400,
            detail="Explicit confirmation (confirm_restore=true) is required before restoring.",
        )

    record = db.scalar(select(BackupRecord).where(BackupRecord.id == backup_id))
    if not record:
        raise HTTPException(status_code=404, detail="Backup record not found.")

    message = restore_backup_artifact(record)
    record_audit(
        db,
        action="BACKUP_RESTORE",
        entity_type="backup_record",
        user_id=ctx.user.id,
        entity_id=record.id,
        details={"backup_type": record.backup_type.value, "file_path": record.file_path},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return {"message": message}
