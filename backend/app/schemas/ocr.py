import uuid
from datetime import date, datetime

from pydantic import BaseModel, Field

from app.db.models import DigitizationStatus, OCRStatus


class OCREngineStatusOut(BaseModel):
    available: bool
    tesseract_cmd: str | None
    languages: list[str]
    has_eng: bool
    has_amh: bool
    confidence_threshold: float
    error: str | None


class OCRQueueItemOut(BaseModel):
    ocr_result_id: uuid.UUID
    document_id: uuid.UUID
    document_uid: str
    title: str
    ec_year: int
    section_id: uuid.UUID
    section_name: str
    original_filename: str
    mime_type: str
    status: OCRStatus
    language_hint: str
    confidence_score: float | None
    needs_manual_review: bool
    error_message: str | None
    processed_at: datetime | None
    updated_at: datetime


class OCRQueueResponse(BaseModel):
    items: list[OCRQueueItemOut]
    total: int
    counts_by_status: dict[str, int]


class OCRRunRequest(BaseModel):
    language_hint: str = Field(default="eng+amh", max_length=32)
    flag_manual_review: bool = False
    run_immediately: bool = False


class OCRReviewHistoryOut(BaseModel):
    id: uuid.UUID
    reviewer_id: uuid.UUID | None
    reviewer_name: str | None
    previous_text: str | None
    updated_text: str
    review_note: str | None
    created_at: datetime


class DetectedDateOut(BaseModel):
    raw_text: str
    calendar: str
    ec_year: int | None
    ec_month: int | None
    ec_day: int | None
    gregorian_date: date | None
    display_label: str


class LowConfidenceWordOut(BaseModel):
    word: str
    confidence: float
    page: int = 1


class OCRResultDetailOut(BaseModel):
    id: uuid.UUID
    document_id: uuid.UUID
    document_file_id: uuid.UUID
    status: OCRStatus
    language_hint: str
    extracted_text_raw: str | None
    extracted_text_corrected: str | None
    confidence_score: float | None
    needs_manual_review: bool
    extraction_source: str | None = None
    page_count: int | None = None
    low_confidence_words: list[LowConfidenceWordOut] = Field(default_factory=list)
    error_message: str | None
    processed_at: datetime | None
    updated_at: datetime
    digitization_status: DigitizationStatus
    detected_dates: list[DetectedDateOut] = Field(default_factory=list)
    history: list[OCRReviewHistoryOut]


class OCRReviewUpdateRequest(BaseModel):
    corrected_text: str
    review_note: str | None = Field(default=None, max_length=1000)
    mark_verified: bool = True
    needs_manual_review: bool = False
