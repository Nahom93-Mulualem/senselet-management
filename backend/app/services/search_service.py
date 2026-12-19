import re
import uuid
from typing import Any

from sqlalchemy import Float, case, cast, exists, func, literal, or_, select
from sqlalchemy.orm import Session

from app.core.auth import UserContext
from app.db.models import (
    ConfidentialityLevel,
    DigitizationStatus,
    Document,
    DocumentProject,
    DocumentType,
    OCRResult,
    OCRStatus,
    Project,
    Section,
)
from app.schemas.search import SearchResponse, SearchResultItem
from app.services.document_access import apply_document_access_filter


def _extract_snippet(text: str | None, query: str | None, max_len: int = 220) -> str | None:
    """Return a clean plain-text excerpt around the first matched term in English or Amharic text."""
    if not text:
        return None
    normalized = re.sub(r"\s+", " ", text).strip()
    if not normalized:
        return None
    if not query or not query.strip():
        return normalized[:max_len] + ("..." if len(normalized) > max_len else "")

    terms = [t for t in query.strip().split() if t]
    lowered = normalized.lower()
    match_pos = -1
    for term in terms:
        pos = lowered.find(term.lower())
        if pos != -1:
            match_pos = pos
            break

    if match_pos == -1:
        return normalized[:max_len] + ("..." if len(normalized) > max_len else "")

    start = max(0, match_pos - 70)
    end = min(len(normalized), start + max_len)
    prefix = "..." if start > 0 else ""
    suffix = "..." if end < len(normalized) else ""
    return f"{prefix}{normalized[start:end]}{suffix}"


def search_documents(
    db: Session,
    ctx: UserContext,
    *,
    q: str | None = None,
    document_uid: str | None = None,
    reference_number: str | None = None,
    ec_year: int | None = None,
    section_id: uuid.UUID | None = None,
    project_id: uuid.UUID | None = None,
    document_type_id: uuid.UUID | None = None,
    confidentiality_level: ConfidentialityLevel | None = None,
    digitization_status: DigitizationStatus | None = None,
    ocr_status: OCRStatus | None = None,
    page: int = 1,
    page_size: int = 20,
) -> SearchResponse:
    """
    Search authorized documents across metadata, English OCR text (tsvector),
    and Amharic Ethiopic OCR text (simple tsvector + trigram/ILIKE matching).
    """
    text_expr = func.coalesce(OCRResult.extracted_text_corrected, OCRResult.extracted_text_raw, "")

    stmt = (
        select(Document, Section, DocumentType, Project)
        .join(Section, Document.section_id == Section.id)
        .join(DocumentType, Document.document_type_id == DocumentType.id)
        .outerjoin(Project, Document.primary_project_id == Project.id)
        .where(Document.is_active.is_(True))
    )
    stmt = apply_document_access_filter(stmt, ctx, db)

    if ec_year is not None:
        stmt = stmt.where(Document.ec_year == ec_year)
    if section_id is not None:
        stmt = stmt.where(Document.section_id == section_id)
    if document_type_id is not None:
        stmt = stmt.where(Document.document_type_id == document_type_id)
    if confidentiality_level is not None:
        stmt = stmt.where(Document.confidentiality_level == confidentiality_level)
    if digitization_status is not None:
        stmt = stmt.where(Document.digitization_status == digitization_status)
    if document_uid and document_uid.strip():
        stmt = stmt.where(Document.document_uid.ilike(f"%{document_uid.strip()}%"))
    if reference_number and reference_number.strip():
        stmt = stmt.where(Document.reference_number.ilike(f"%{reference_number.strip()}%"))
    if project_id is not None:
        stmt = stmt.where(
            or_(
                Document.primary_project_id == project_id,
                Document.id.in_(
                    select(DocumentProject.document_id).where(DocumentProject.project_id == project_id)
                ),
            )
        )
    if ocr_status is not None:
        stmt = stmt.where(
            exists(
                select(OCRResult.id).where(
                    OCRResult.document_id == Document.id,
                    OCRResult.status == ocr_status,
                )
            )
        )

    cleaned_q = q.strip() if q and q.strip() else None
    rank_expr: Any = literal(0.0)

    if cleaned_q:
        like_pattern = f"%{cleaned_q}%"
        ts_query_en = func.websearch_to_tsquery("english", cleaned_q)
        ts_query_simple = func.plainto_tsquery("simple", cleaned_q)

        ocr_text_match = exists(
            select(OCRResult.id).where(
                OCRResult.document_id == Document.id,
                or_(
                    OCRResult.search_vector.op("@@")(ts_query_en),
                    OCRResult.search_vector.op("@@")(ts_query_simple),
                    text_expr.ilike(like_pattern),
                ),
            )
        )

        stmt = stmt.where(
            or_(
                Document.title.ilike(like_pattern),
                Document.document_uid.ilike(like_pattern),
                Document.reference_number.ilike(like_pattern),
                Document.description.ilike(like_pattern),
                Document.canonical_name.ilike(like_pattern),
                ocr_text_match,
            )
        )

        ocr_rank_subq = (
            select(
                func.coalesce(
                    func.max(
                        func.ts_rank_cd(OCRResult.search_vector, ts_query_en)
                        + func.ts_rank_cd(OCRResult.search_vector, ts_query_simple)
                    ),
                    0.0,
                )
            )
            .where(OCRResult.document_id == Document.id)
            .correlate(Document)
            .scalar_subquery()
        )

        metadata_boost = (
            case((Document.document_uid.ilike(like_pattern), 3.0), else_=0.0)
            + case((Document.reference_number.ilike(like_pattern), 2.5), else_=0.0)
            + case((Document.title.ilike(like_pattern), 2.0), else_=0.0)
            + case((Document.description.ilike(like_pattern), 0.8), else_=0.0)
        )
        rank_expr = cast(ocr_rank_subq, Float) + metadata_boost

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0

    ordered_stmt = stmt.add_columns(rank_expr.label("relevance_score"))
    if cleaned_q:
        ordered_stmt = ordered_stmt.order_by(rank_expr.desc(), Document.created_at.desc())
    else:
        ordered_stmt = ordered_stmt.order_by(Document.created_at.desc())

    rows = db.execute(
        ordered_stmt.offset((page - 1) * page_size).limit(page_size)
    ).all()

    doc_ids = [doc.id for doc, _, _, _, _ in rows]
    ocr_by_doc: dict[uuid.UUID, OCRResult] = {}
    if doc_ids:
        for ocr_row in db.scalars(
            select(OCRResult).where(OCRResult.document_id.in_(doc_ids))
        ).all():
            ocr_by_doc.setdefault(ocr_row.document_id, ocr_row)

    items: list[SearchResultItem] = []
    for doc, sec, dt, proj, score in rows:
        ocr_row = ocr_by_doc.get(doc.id)
        ocr_body = (
            (ocr_row.extracted_text_corrected or ocr_row.extracted_text_raw)
            if ocr_row
            else None
        )

        matched_in: list[str] = []
        if cleaned_q:
            q_low = cleaned_q.lower()
            if q_low in (doc.title or "").lower():
                matched_in.append("Title")
            if q_low in (doc.document_uid or "").lower():
                matched_in.append("Document ID")
            if q_low in (doc.reference_number or "").lower():
                matched_in.append("Reference No.")
            if q_low in (doc.description or "").lower():
                matched_in.append("Description")
            if ocr_body and any(tok.lower() in ocr_body.lower() for tok in cleaned_q.split()):
                matched_in.append("OCR Text")
            if not matched_in and ocr_body:
                matched_in.append("OCR Text")
        else:
            matched_in.append("Filter")

        items.append(
            SearchResultItem(
                id=doc.id,
                document_uid=doc.document_uid,
                canonical_name=doc.canonical_name,
                title=doc.title,
                reference_number=doc.reference_number,
                ec_year=doc.ec_year,
                ec_month=doc.ec_month,
                ec_day=doc.ec_day,
                gregorian_date=doc.gregorian_date,
                section_id=sec.id,
                section_name=sec.name,
                section_code=sec.code,
                primary_project_id=proj.id if proj else None,
                primary_project_code=proj.code if proj else None,
                primary_project_name=proj.name if proj else None,
                document_type_id=dt.id,
                document_type_name=dt.name,
                confidentiality_level=doc.confidentiality_level,
                digitization_status=doc.digitization_status,
                ocr_status=ocr_row.status if ocr_row else None,
                matched_in=matched_in,
                snippet=_extract_snippet(ocr_body or doc.description, cleaned_q),
                relevance_score=round(float(score or 0.0), 4),
                created_at=doc.created_at,
            )
        )

    return SearchResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        query=cleaned_q,
    )
