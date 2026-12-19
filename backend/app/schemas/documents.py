import uuid
from datetime import date, datetime

from pydantic import BaseModel, Field

from app.db.models import ConfidentialityLevel, DigitizationStatus, OCRStatus


class DocumentFileOut(BaseModel):
    id: uuid.UUID
    original_filename: str
    stored_filename: str
    mime_type: str
    file_size_bytes: int
    sha256_checksum: str
    page_count: int | None
    is_primary: bool
    ocr_result_id: uuid.UUID | None = None
    ocr_status: OCRStatus | None
    uploaded_at: datetime


class DocumentProjectBrief(BaseModel):
    id: uuid.UUID
    code: str
    name: str
    reference_number: str | None
    section_name: str
    section_code: str


class DocumentCapabilitiesOut(BaseModel):
    can_view: bool
    can_download: bool
    can_edit_metadata: bool
    can_verify_ocr: bool
    can_flag_mistaken: bool
    can_deactivate: bool


class DocumentListItem(BaseModel):
    id: uuid.UUID
    document_uid: str
    canonical_name: str
    title: str
    reference_number: str | None
    ec_year: int
    ec_month: int | None
    ec_day: int | None
    gregorian_date: date | None
    section_id: uuid.UUID
    section_name: str
    section_code: str
    primary_project_id: uuid.UUID | None
    primary_project_code: str | None = None
    primary_project_name: str | None
    document_type_id: uuid.UUID
    document_type_name: str
    confidentiality_level: ConfidentialityLevel
    digitization_status: DigitizationStatus
    ocr_status: OCRStatus | None
    file_count: int
    is_active: bool
    is_flagged_mistaken: bool = False
    mistaken_reason: str | None = None
    flagged_at: datetime | None = None
    created_at: datetime


class DocumentDetailOut(BaseModel):
    id: uuid.UUID
    document_uid: str
    canonical_name: str
    title: str
    reference_number: str | None
    description: str | None
    ethiopian_year_id: uuid.UUID
    ec_year: int
    ec_month: int | None
    ec_day: int | None
    gregorian_date: date | None
    section_id: uuid.UUID
    section_name: str
    section_code: str
    primary_project_id: uuid.UUID | None
    projects: list[DocumentProjectBrief]
    document_type_id: uuid.UUID
    document_type_name: str
    confidentiality_level: ConfidentialityLevel
    digitization_status: DigitizationStatus
    is_active: bool
    is_flagged_mistaken: bool = False
    mistaken_reason: str | None = None
    flagged_by_name: str | None = None
    flagged_at: datetime | None = None
    deactivated_by_name: str | None = None
    deactivated_at: datetime | None = None
    deactivation_reason: str | None = None
    verified_by_name: str | None = None
    verified_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    files: list[DocumentFileOut]
    ocr_result_id: uuid.UUID | None = None
    ocr_status: OCRStatus | None
    ocr_text: str | None
    ocr_confidence: float | None
    needs_manual_review: bool
    ocr_error: str | None = None
    capabilities: DocumentCapabilitiesOut


class DocumentListResponse(BaseModel):
    items: list[DocumentListItem]
    total: int
    page: int
    page_size: int


class DocumentMetadataUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    canonical_name: str | None = Field(default=None, max_length=120)
    reference_number: str | None = Field(default=None, max_length=120)
    description: str | None = None
    ethiopian_year_id: uuid.UUID | None = None
    ec_month: int | None = Field(default=None, ge=1, le=13)
    ec_day: int | None = Field(default=None, ge=1, le=30)
    gregorian_date: date | None = None
    section_id: uuid.UUID | None = None
    primary_project_id: uuid.UUID | None = None
    project_ids: list[uuid.UUID] | None = None
    document_type_id: uuid.UUID | None = None
    confidentiality_level: ConfidentialityLevel | None = None
    digitization_status: DigitizationStatus | None = None


class DocumentAccessGrantCreate(BaseModel):
    user_id: uuid.UUID | None = None
    role_id: uuid.UUID | None = None
    can_view: bool = True
    can_download: bool = False
    can_edit_metadata: bool = False
    can_verify_ocr: bool = False


class DocumentAccessGrantOut(BaseModel):
    id: uuid.UUID
    document_id: uuid.UUID | None
    user_id: uuid.UUID | None
    username: str | None
    role_id: uuid.UUID | None
    role_name: str | None
    can_view: bool
    can_download: bool
    can_edit_metadata: bool
    can_verify_ocr: bool
    created_at: datetime


class PhysicalDocumentRegister(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    ethiopian_year_id: uuid.UUID
    section_id: uuid.UUID
    document_type_id: uuid.UUID
    primary_project_id: uuid.UUID | None = None
    reference_number: str | None = Field(default=None, max_length=120)
    description: str | None = None
    confidentiality_level: ConfidentialityLevel = ConfidentialityLevel.INTERNAL
    digitization_status: DigitizationStatus = DigitizationStatus.IDENTIFIED


class ApplyDocumentDateRequest(BaseModel):
    calendar: str = Field(pattern=r"^(EC|GC)$")
    ec_year: int | None = Field(default=None, ge=1900, le=2200)
    ec_month: int | None = Field(default=None, ge=1, le=13)
    ec_day: int | None = Field(default=None, ge=1, le=30)
    gregorian_date: date | None = None


class MistakenFlagRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class DocumentDeactivateRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=500)
