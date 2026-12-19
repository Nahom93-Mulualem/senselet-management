import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.auth import UserContext, get_current_user
from app.db.models import ConfidentialityLevel, DigitizationStatus, OCRStatus
from app.db.session import get_db
from app.schemas.search import SearchResponse
from app.services.search_service import search_documents

router = APIRouter(prefix="/search", tags=["Search"])


@router.get("", response_model=SearchResponse)
def search_archive(
    q: str | None = Query(default=None, description="Full-text English & Amharic query or metadata keyword"),
    document_uid: str | None = Query(default=None),
    reference_number: str | None = Query(default=None),
    ec_year: int | None = Query(default=None),
    section_id: uuid.UUID | None = Query(default=None),
    project_id: uuid.UUID | None = Query(default=None),
    document_type_id: uuid.UUID | None = Query(default=None),
    confidentiality_level: ConfidentialityLevel | None = Query(default=None),
    digitization_status: DigitizationStatus | None = Query(default=None),
    ocr_status: OCRStatus | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Execute permission-enforced metadata and full-text English/Amharic search."""
    return search_documents(
        db,
        ctx,
        q=q,
        document_uid=document_uid,
        reference_number=reference_number,
        ec_year=ec_year,
        section_id=section_id,
        project_id=project_id,
        document_type_id=document_type_id,
        confidentiality_level=confidentiality_level,
        digitization_status=digitization_status,
        ocr_status=ocr_status,
        page=page,
        page_size=page_size,
    )
