import uuid
from datetime import datetime

from pydantic import BaseModel


class YearCountItem(BaseModel):
    ec_year: int
    label: str
    count: int


class SectionCountItem(BaseModel):
    section_id: uuid.UUID
    section_code: str
    section_name: str
    count: int


class ProjectCountItem(BaseModel):
    project_id: uuid.UUID
    project_code: str
    project_name: str
    section_code: str
    section_name: str
    count: int


class RecentActivityItem(BaseModel):
    id: uuid.UUID
    action: str
    entity_type: str
    entity_id: str | None
    document_id: uuid.UUID | None
    actor_username: str | None
    actor_name: str | None
    created_at: datetime


class DashboardSummaryOut(BaseModel):
    scope: str  # "organization" | "section"
    total_registered_documents: int
    total_scanned_or_uploaded: int
    documents_pending_ocr: int
    documents_requiring_verification: int
    documents_verified: int
    digitization_completion_pct: float
    by_year: list[YearCountItem]
    by_section: list[SectionCountItem]
    by_project: list[ProjectCountItem]
    by_digitization_status: dict[str, int]
    recent_activities: list[RecentActivityItem]


class DigitizationProgressRow(BaseModel):
    ec_year: int
    section_id: uuid.UUID
    section_code: str
    section_name: str
    total_identified: int
    scanned_count: int
    uploaded_count: int
    ocr_completed_count: int
    verified_count: int
    pending_digitization_count: int
    completion_pct: float


class DigitizationReportOut(BaseModel):
    scope: str
    totals: DigitizationProgressRow | None
    rows: list[DigitizationProgressRow]


class AuditLogItemOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID | None
    username: str | None
    full_name: str | None
    action: str
    entity_type: str
    entity_id: str | None
    document_id: uuid.UUID | None
    details: dict | None
    ip_address: str | None
    created_at: datetime


class AuditLogListResponse(BaseModel):
    items: list[AuditLogItemOut]
    total: int
    page: int
    page_size: int
