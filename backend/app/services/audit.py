import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import AuditLog


def record_audit(
    db: Session,
    *,
    action: str,
    entity_type: str,
    user_id: uuid.UUID | None = None,
    entity_id: str | uuid.UUID | None = None,
    document_id: uuid.UUID | None = None,
    details: dict[str, Any] | None = None,
    ip_address: str | None = None,
) -> AuditLog:
    """Append an immutable audit log entry within the active DB transaction."""
    entry = AuditLog(
        user_id=user_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        document_id=document_id,
        details=details,
        ip_address=ip_address,
    )
    db.add(entry)
    return entry
