import uuid
from datetime import date, datetime

from pydantic import BaseModel

from app.db.models import ConfidentialityLevel, DigitizationStatus, OCRStatus


class SearchResultItem(BaseModel):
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
    matched_in: list[str]
    snippet: str | None
    relevance_score: float
    created_at: datetime


class SearchResponse(BaseModel):
    items: list[SearchResultItem]
    total: int
    page: int
    page_size: int
    query: str | None
