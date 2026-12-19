import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.auth import UserContext, get_current_user, require_permission
from app.core.config import get_settings
from app.db.models import (
    DigitizationStatus,
    Document,
    DocumentFile,
    OCRResult,
    OCRReviewHistory,
    OCRStatus,
    Section,
    User,
)
from app.db.session import SessionLocal, get_db
from app.schemas.ocr import (
    DetectedDateOut,
    LowConfidenceWordOut,
    OCREngineStatusOut,
    OCRQueueItemOut,
    OCRQueueResponse,
    OCRResultDetailOut,
    OCRReviewHistoryOut,
    OCRReviewUpdateRequest,
    OCRRunRequest,
)
from app.services.audit import record_audit
from app.services.date_extractor import extract_candidate_dates
from app.services.document_access import (
    apply_document_access_filter,
    evaluate_document_access,
)
from app.services.ocr_pipeline import (
    inspect_ocr_engine,
    process_ocr_job,
    run_background_ocr_for_document,
    update_ocr_search_vector,
)
from app.workers.ocr_worker import process_pending_batch

router = APIRouter(prefix="/ocr", tags=["OCR & Review"])


def _load_review_history(db: Session, ocr_result_id: uuid.UUID) -> list[OCRReviewHistoryOut]:
    rows = db.execute(
        select(OCRReviewHistory, User)
        .outerjoin(User, OCRReviewHistory.reviewer_id == User.id)
        .where(OCRReviewHistory.ocr_result_id == ocr_result_id)
        .order_by(OCRReviewHistory.created_at.desc())
    ).all()
    return [
        OCRReviewHistoryOut(
            id=h.id,
            reviewer_id=h.reviewer_id,
            reviewer_name=u.full_name if u else "System",
            previous_text=h.previous_text,
            updated_text=h.updated_text,
            review_note=h.review_note,
            created_at=h.created_at,
        )
        for h, u in rows
    ]


@router.get("/status", response_model=OCREngineStatusOut)
def get_ocr_engine_status(
    ctx: UserContext = Depends(get_current_user),
):
    """Report Tesseract OCR binary and English/Amharic traineddata availability."""
    settings = get_settings()
    engine = inspect_ocr_engine()
    return OCREngineStatusOut(
        available=engine.available,
        tesseract_cmd=engine.tesseract_cmd,
        languages=engine.languages,
        has_eng=engine.has_eng,
        has_amh=engine.has_amh,
        confidence_threshold=settings.OCR_CONFIDENCE_THRESHOLD,
        error=engine.error,
    )


@router.get("/queue", response_model=OCRQueueResponse)
def list_ocr_queue(
    status_filter: OCRStatus | None = Query(default=None, alias="status"),
    section_id: uuid.UUID | None = Query(default=None),
    ec_year: int | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    ctx: UserContext = Depends(require_permission("ocr.run", "ocr.verify", "documents.view_all", "documents.view_section")),
    db: Session = Depends(get_db),
):
    """List OCR jobs filtered by status, section, and year within the user's access boundaries."""
    base_stmt = (
        select(OCRResult, Document, DocumentFile, Section)
        .join(Document, OCRResult.document_id == Document.id)
        .join(DocumentFile, OCRResult.document_file_id == DocumentFile.id)
        .join(Section, Document.section_id == Section.id)
        .where(Document.is_active.is_(True))
    )
    base_stmt = apply_document_access_filter(base_stmt, ctx, db)

    if section_id:
        base_stmt = base_stmt.where(Document.section_id == section_id)
    if ec_year:
        base_stmt = base_stmt.where(Document.ec_year == ec_year)

    counts: dict[str, int] = {s.value: 0 for s in OCRStatus}
    count_rows = db.execute(
        select(OCRResult.status, func.count(OCRResult.id))
        .select_from(base_stmt.subquery())
        .group_by(OCRResult.status)
    )
    # Count via filtered OCRResult IDs directly
    filtered_ids_subq = base_stmt.with_only_columns(OCRResult.id.label("ocr_id")).subquery()
    for st_val, cnt in db.execute(
        select(OCRResult.status, func.count(OCRResult.id))
        .where(OCRResult.id.in_(select(filtered_ids_subq.c.ocr_id)))
        .group_by(OCRResult.status)
    ).all():
        counts[st_val.value] = cnt

    filtered_stmt = base_stmt
    if status_filter:
        filtered_stmt = filtered_stmt.where(OCRResult.status == status_filter)

    total = db.scalar(select(func.count()).select_from(filtered_stmt.subquery())) or 0
    rows = db.execute(
        filtered_stmt.order_by(OCRResult.updated_at.desc()).limit(limit)
    ).all()

    items = [
        OCRQueueItemOut(
            ocr_result_id=ocr.id,
            document_id=doc.id,
            document_uid=doc.document_uid,
            title=doc.title,
            ec_year=doc.ec_year,
            section_id=sec.id,
            section_name=sec.name,
            original_filename=df.original_filename,
            mime_type=df.mime_type,
            status=ocr.status,
            language_hint=ocr.language_hint,
            confidence_score=ocr.confidence_score,
            needs_manual_review=ocr.needs_manual_review,
            error_message=ocr.error_message,
            processed_at=ocr.processed_at,
            updated_at=ocr.updated_at,
        )
        for ocr, doc, df, sec in rows
    ]

    return OCRQueueResponse(items=items, total=total, counts_by_status=counts)


@router.post("/documents/{document_id}/run")
def trigger_document_ocr(
    document_id: uuid.UUID,
    payload: OCRRunRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    ctx: UserContext = Depends(require_permission("ocr.run")),
    db: Session = Depends(get_db),
):
    """Queue or immediately run OCR for all files attached to a document."""
    row = db.execute(
        select(Document, Section)
        .join(Section, Document.section_id == Section.id)
        .where(Document.id == document_id)
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found.")

    document, section = row
    caps = evaluate_document_access(db, ctx, document, section)
    if not caps.can_view:
        raise HTTPException(status_code=403, detail="Not authorized to access this document.")

    ocr_rows = list(
        db.scalars(select(OCRResult).where(OCRResult.document_id == document.id)).all()
    )
    if not ocr_rows:
        files = list(db.scalars(select(DocumentFile).where(DocumentFile.document_id == document.id)).all())
        if not files:
            raise HTTPException(
                status_code=400,
                detail="This document has no attached files to process with OCR.",
            )
        for df in files:
            ocr = OCRResult(
                document_id=document.id,
                document_file_id=df.id,
                status=OCRStatus.PENDING,
                language_hint=payload.language_hint,
            )
            db.add(ocr)
            ocr_rows.append(ocr)
        db.flush()

    queued_rows: list[OCRResult] = []
    for ocr in ocr_rows:
        if ocr.status == OCRStatus.PROCESSING and not payload.flag_manual_review:
            continue
        ocr.language_hint = payload.language_hint
        if payload.flag_manual_review:
            ocr.status = OCRStatus.REQUIRES_REVIEW
            ocr.needs_manual_review = True
        else:
            ocr.status = OCRStatus.PENDING
            ocr.error_message = None
        queued_rows.append(ocr)

    record_audit(
        db,
        action="OCR_TRIGGERED",
        entity_type="document",
        user_id=ctx.user.id,
        entity_id=document.id,
        document_id=document.id,
        details={
            "language_hint": payload.language_hint,
            "flag_manual_review": payload.flag_manual_review,
            "run_immediately": payload.run_immediately,
        },
        ip_address=request.client.host if request.client else None,
    )

    if payload.run_immediately and not payload.flag_manual_review:
        for ocr in queued_rows:
            process_ocr_job(db, ocr)
        db.commit()
        return {"message": "OCR processing finished.", "processed": len(queued_rows)}

    db.commit()
    if not payload.flag_manual_review and queued_rows:
        background_tasks.add_task(run_background_ocr_for_document, document.id)

    if not queued_rows and not payload.flag_manual_review:
        return {"message": "OCR is already processing for this document.", "queued": 0}
    return {"message": "OCR job queued.", "queued": len(queued_rows)}


def _run_pending_batch_background(limit: int) -> None:
    with SessionLocal() as bg_db:
        process_pending_batch(bg_db, limit=limit)


@router.post("/worker/process-pending")
def process_pending_ocr_queue(
    request: Request,
    background_tasks: BackgroundTasks,
    limit: int = Query(default=10, ge=1, le=50),
    ctx: UserContext = Depends(require_permission("ocr.run", "system.configure")),
    db: Session = Depends(get_db),
):
    """Queue a batch of pending OCR jobs in the background so HTTP never times out on multi-page PDFs."""
    pending_count = (
        db.scalar(select(func.count(OCRResult.id)).where(OCRResult.status == OCRStatus.PENDING))
        or 0
    )
    if pending_count > 0:
        background_tasks.add_task(_run_pending_batch_background, limit)
    record_audit(
        db,
        action="OCR_BATCH_PROCESSED",
        entity_type="ocr_worker",
        user_id=ctx.user.id,
        details={"queued_count": min(pending_count, limit)},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return {
        "queued": min(pending_count, limit),
        "message": (
            f"Started background OCR for {min(pending_count, limit)} pending job(s)."
            if pending_count > 0
            else "No pending OCR jobs in queue."
        ),
    }


def _build_ocr_detail_out(
    ocr: OCRResult,
    document: Document,
    history: list[OCRReviewHistoryOut],
    page_count: int | None = None,
) -> OCRResultDetailOut:
    active_text = ocr.extracted_text_corrected or ocr.extracted_text_raw
    detected = [
        DetectedDateOut(
            raw_text=c.raw_text,
            calendar=c.calendar,
            ec_year=c.ec_year,
            ec_month=c.ec_month,
            ec_day=c.ec_day,
            gregorian_date=c.gregorian_date,
            display_label=c.display_label,
        )
        for c in extract_candidate_dates(active_text)
    ]
    raw_low = ocr.low_confidence_words or []
    low_words = [
        LowConfidenceWordOut(
            word=str(item.get("word", "")),
            confidence=float(item.get("confidence", 0.0)),
            page=int(item.get("page", 1)),
        )
        for item in raw_low
        if isinstance(item, dict) and item.get("word")
    ]
    return OCRResultDetailOut(
        id=ocr.id,
        document_id=ocr.document_id,
        document_file_id=ocr.document_file_id,
        status=ocr.status,
        language_hint=ocr.language_hint,
        extracted_text_raw=ocr.extracted_text_raw,
        extracted_text_corrected=ocr.extracted_text_corrected,
        confidence_score=ocr.confidence_score,
        needs_manual_review=ocr.needs_manual_review,
        extraction_source=ocr.extraction_source,
        page_count=page_count,
        low_confidence_words=low_words,
        error_message=ocr.error_message,
        processed_at=ocr.processed_at,
        updated_at=ocr.updated_at,
        digitization_status=document.digitization_status,
        detected_dates=detected,
        history=history,
    )


@router.get("/results/{ocr_result_id}", response_model=OCRResultDetailOut)
def get_ocr_result_detail(
    ocr_result_id: uuid.UUID,
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.execute(
        select(OCRResult, Document, Section, DocumentFile)
        .join(Document, OCRResult.document_id == Document.id)
        .join(Section, Document.section_id == Section.id)
        .join(DocumentFile, OCRResult.document_file_id == DocumentFile.id)
        .where(OCRResult.id == ocr_result_id)
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="OCR result not found.")

    ocr, document, section, doc_file = row
    caps = evaluate_document_access(db, ctx, document, section)
    if not caps.can_view:
        raise HTTPException(status_code=403, detail="Not authorized to access this document.")

    return _build_ocr_detail_out(ocr, document, _load_review_history(db, ocr.id), page_count=doc_file.page_count)


@router.put("/results/{ocr_result_id}/review", response_model=OCRResultDetailOut)
def submit_ocr_review(
    ocr_result_id: uuid.UUID,
    payload: OCRReviewUpdateRequest,
    request: Request,
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Save human-corrected English/Amharic OCR text, append OCR_Review_History, and update search_vector."""
    row = db.execute(
        select(OCRResult, Document, Section, DocumentFile)
        .join(Document, OCRResult.document_id == Document.id)
        .join(Section, Document.section_id == Section.id)
        .join(DocumentFile, OCRResult.document_file_id == DocumentFile.id)
        .where(OCRResult.id == ocr_result_id)
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="OCR result not found.")

    ocr, document, section, doc_file = row
    caps = evaluate_document_access(db, ctx, document, section)
    if not caps.can_view or not caps.can_verify_ocr:
        raise HTTPException(status_code=403, detail="You do not have permission to verify or correct OCR text.")
    if payload.mark_verified and not ctx.has_permission("ocr.verify") and not caps.can_verify_ocr:
        raise HTTPException(status_code=403, detail="You do not have verify permission.")

    previous_text = ocr.extracted_text_corrected or ocr.extracted_text_raw
    text_changed = payload.corrected_text != (previous_text or "")
    was_verified = document.digitization_status in (
        DigitizationStatus.VERIFIED,
        DigitizationStatus.ARCHIVED,
    )
    now = datetime.now(timezone.utc)

    ocr.extracted_text_corrected = payload.corrected_text

    if payload.needs_manual_review or (was_verified and text_changed and not payload.mark_verified):
        ocr.status = OCRStatus.REQUIRES_REVIEW
        ocr.needs_manual_review = True
        if was_verified:
            document.digitization_status = DigitizationStatus.OCR_COMPLETED
            document.verified_by = None
            document.verified_at = None
        audit_action = "OCR_REOPENED_FOR_REVIEW" if was_verified and text_changed else "OCR_CORRECTED"
    elif payload.mark_verified:
        ocr.status = OCRStatus.COMPLETED
        ocr.needs_manual_review = False
        document.digitization_status = DigitizationStatus.VERIFIED
        document.verified_by = ctx.user.id
        document.verified_at = now
        audit_action = "OCR_VERIFIED"
    else:
        ocr.status = OCRStatus.COMPLETED
        ocr.needs_manual_review = False
        audit_action = "OCR_CORRECTED"

    update_ocr_search_vector(db, ocr, document)

    db.add(
        OCRReviewHistory(
            ocr_result_id=ocr.id,
            document_id=document.id,
            reviewer_id=ctx.user.id,
            previous_text=previous_text,
            updated_text=payload.corrected_text,
            review_note=payload.review_note,
        )
    )

    record_audit(
        db,
        action=audit_action,
        entity_type="ocr_result",
        user_id=ctx.user.id,
        entity_id=ocr.id,
        document_id=document.id,
        details={
            "mark_verified": payload.mark_verified,
            "needs_manual_review": ocr.needs_manual_review,
            "reopened_from_verified": bool(was_verified and text_changed and not payload.mark_verified),
            "actor_username": ctx.user.username,
            "actor_name": ctx.user.full_name,
            "timestamp": now.isoformat(),
            "verified_by": str(ctx.user.id) if audit_action == "OCR_VERIFIED" else None,
            "verified_at": now.isoformat() if audit_action == "OCR_VERIFIED" else None,
            "review_note": payload.review_note,
        },
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(ocr)

    return _build_ocr_detail_out(ocr, document, _load_review_history(db, ocr.id), page_count=doc_file.page_count)
