import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.db.models import BackupStatus, BackupType


class BackupCreateRequest(BaseModel):
    backup_type: BackupType = BackupType.FULL
    storage_tier: str = Field(default="local_primary", max_length=64)
    notes: str | None = Field(default=None, max_length=500)


class BackupRestoreRequest(BaseModel):
    confirm_restore: bool = False


class BackupRecordOut(BaseModel):
    id: uuid.UUID
    backup_type: BackupType
    storage_tier: str
    file_path: str
    size_bytes: int | None
    checksum: str | None
    status: BackupStatus
    initiated_by: uuid.UUID | None
    initiated_by_name: str | None
    verified_at: datetime | None
    notes: str | None
    created_at: datetime


class BackupOverviewOut(BaseModel):
    total_backups: int
    verified_backups: int
    failed_backups: int
    secondary_nas_configured: bool
    records: list[BackupRecordOut]
