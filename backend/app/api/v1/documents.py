import io
import uuid
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Annotated

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Body,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.core.auth import UserContext, get_current_user, require_permission
from app.db.models import (
    ConfidentialityLevel,
    DigitizationStatus,
    Document,
    DocumentAccessPermission,
    DocumentFile,
    DocumentProject,
    DocumentType,
    EthiopianYear,
    OCRResult,
    OCRStatus,
    Project,
    Role,
    Section,
    User,
)
from app.db.session import get_db
from app.schemas.documents import (
    ApplyDocumentDateRequest,
    DocumentAccessGrantCreate,
    DocumentAccessGrantOut,
    DocumentCapabilitiesOut,
    DocumentDeactivateRequest,
    DocumentDetailOut,
    DocumentFileOut,
    DocumentListItem,
    DocumentListResponse,
    DocumentMetadataUpdate,
    DocumentProjectBrief,
    MistakenFlagRequest,
    PhysicalDocumentRegister,
)
from app.services.audit import record_audit
from app.services.document_access import (
    apply_document_access_filter,
    evaluate_document_access,
)
from app.services.ethiopian_calendar import ec_to_gregorian, gregorian_to_ec
from app.services.ocr_pipeline import (
    run_background_ocr_for_document,
    update_ocr_search_vector,
)
from app.services.storage import (
    build_canonical_name,
    resolve_storage_path,
    sanitize_canonical_name,
    save_immutable_upload,
)

router = APIRouter(prefix="/documents", tags=["Documents"])


def _validate_projects_belong_to_section(
    db: Session,
    project_ids: list[uuid.UUID],
    section: Section,
) -> list[Project]:
    """Ensure every linked project belongs strictly to the document's parent section."""
    if not project_ids:
        return []
    proj_rows = list(db.scalars(select(Project).where(Project.id.in_(project_ids))).all())
    if len(proj_rows) != len(set(project_ids)):
        raise HTTPException(status_code=400, detail="One or more linked projects do not exist.")
    for proj in proj_rows:
        if proj.section_id != section.id:
            owner_sec = db.scalar(select(Section).where(Section.id == proj.section_id))
            owner_label = f"{owner_sec.name} ({owner_sec.code})" if owner_sec else "another section"
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Project '{proj.name}' belongs to {owner_label}, "
                    f"not {section.name} ({section.code})."
                ),
            )
    return proj_rows


def _generate_document_uid(db: Session, ec_year: int, section_code: str) -> str:
    """Generate a unique human-readable archive identifier such as CDADMS-2001EC-ENG-0001."""
    count = db.scalar(select(func.count(Document.id)).where(Document.ec_year == ec_year)) or 0
    seq = count + 1
    while True:
        candidate = f"CDADMS-{ec_year}EC-{section_code.upper()}-{seq:04d}"
        if not db.scalar(select(Document.id).where(Document.document_uid == candidate)):
            return candidate
        seq += 1


def _load_authorized_document(
    db: Session,
    ctx: UserContext,
    document_id: uuid.UUID,
):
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
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to access this document.",
        )
    if not document.is_active and not caps.can_deactivate:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found or has been deactivated.",
        )
    return document, section, caps


def _document_to_detail(
    db: Session,
    document: Document,
    section: Section,
    caps,
) -> DocumentDetailOut:
    doc_type = db.scalar(select(DocumentType).where(DocumentType.id == document.document_type_id))
    projects = list(
        db.scalars(
            select(Project)
            .join(DocumentProject, DocumentProject.project_id == Project.id)
            .where(DocumentProject.document_id == document.id)
            .order_by(Project.name)
        ).all()
    )
    if not projects and document.primary_project_id:
        primary_proj = db.scalar(select(Project).where(Project.id == document.primary_project_id))
        if primary_proj:
            projects = [primary_proj]

    files = list(
        db.scalars(
            select(DocumentFile)
            .where(DocumentFile.document_id == document.id)
            .order_by(DocumentFile.is_primary.desc(), DocumentFile.uploaded_at)
        ).all()
    )
    ocr_rows = list(
        db.scalars(
            select(OCRResult).where(OCRResult.document_id == document.id)
        ).all()
    )
    ocr_by_file = {o.document_file_id: o for o in ocr_rows}
    primary_ocr = next((o for o in ocr_rows if files and o.document_file_id == files[0].id), ocr_rows[0] if ocr_rows else None)

    combined_text = None
    if primary_ocr:
        combined_text = primary_ocr.extracted_text_corrected or primary_ocr.extracted_text_raw

    flagged_user = (
        db.scalar(select(User).where(User.id == document.flagged_by))
        if document.flagged_by
        else None
    )
    deactivated_user = (
        db.scalar(select(User).where(User.id == document.deactivated_by))
        if document.deactivated_by
        else None
    )
    verified_user = (
        db.scalar(select(User).where(User.id == document.verified_by))
        if document.verified_by
        else None
    )

    return DocumentDetailOut(
        id=document.id,
        document_uid=document.document_uid,
        canonical_name=document.canonical_name,
        title=document.title,
        reference_number=document.reference_number,
        description=document.description,
        ethiopian_year_id=document.ethiopian_year_id,
        ec_year=document.ec_year,
        ec_month=document.ec_month,
        ec_day=document.ec_day,
        gregorian_date=document.gregorian_date,
        section_id=section.id,
        section_name=section.name,
        section_code=section.code,
        primary_project_id=document.primary_project_id,
        projects=[
            DocumentProjectBrief(
                id=p.id,
                code=p.code,
                name=p.name,
                reference_number=p.reference_number,
                section_name=section.name,
                section_code=section.code,
            )
            for p in projects
        ],
        document_type_id=document.document_type_id,
        document_type_name=doc_type.name if doc_type else "Unknown",
        confidentiality_level=document.confidentiality_level,
        digitization_status=document.digitization_status,
        is_active=document.is_active,
        is_flagged_mistaken=document.is_flagged_mistaken,
        mistaken_reason=document.mistaken_reason,
        flagged_by_name=flagged_user.full_name if flagged_user else None,
        flagged_at=document.flagged_at,
        deactivated_by_name=deactivated_user.full_name if deactivated_user else None,
        deactivated_at=document.deactivated_at,
        deactivation_reason=document.deactivation_reason,
        verified_by_name=verified_user.full_name if verified_user else None,
        verified_at=document.verified_at,
        created_at=document.created_at,
        updated_at=document.updated_at,
        files=[
            DocumentFileOut(
                id=f.id,
                original_filename=f.original_filename,
                stored_filename=f.stored_filename,
                mime_type=f.mime_type,
                file_size_bytes=f.file_size_bytes,
                sha256_checksum=f.sha256_checksum,
                page_count=f.page_count,
                is_primary=f.is_primary,
                ocr_result_id=ocr_by_file[f.id].id if f.id in ocr_by_file else None,
                ocr_status=ocr_by_file[f.id].status if f.id in ocr_by_file else None,
                uploaded_at=f.uploaded_at,
            )
            for f in files
        ],
        ocr_result_id=primary_ocr.id if primary_ocr else None,
        ocr_status=primary_ocr.status if primary_ocr else None,
        ocr_text=combined_text,
        ocr_confidence=primary_ocr.confidence_score if primary_ocr else None,
        needs_manual_review=primary_ocr.needs_manual_review if primary_ocr else False,
        ocr_error=primary_ocr.error_message if primary_ocr else None,
        capabilities=DocumentCapabilitiesOut(
            can_view=caps.can_view,
            can_download=caps.can_download,
            can_edit_metadata=caps.can_edit_metadata,
            can_verify_ocr=caps.can_verify_ocr,
            can_flag_mistaken=caps.can_flag_mistaken,
            can_deactivate=caps.can_deactivate,
        ),
    )


@router.get("", response_model=DocumentListResponse)
def list_documents(
    q: str | None = Query(default=None, description="Quick filter across title, document UID, and reference number"),
    ec_year: int | None = Query(default=None),
    section_id: uuid.UUID | None = Query(default=None),
    project_id: uuid.UUID | None = Query(default=None),
    document_type_id: uuid.UUID | None = Query(default=None),
    confidentiality_level: ConfidentialityLevel | None = Query(default=None),
    digitization_status: DigitizationStatus | None = Query(default=None),
    include_inactive: bool = Query(default=False),
    record_state: str = Query(default="active", pattern=r"^(active|flagged|deactivated|all)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List authorized documents filtered by classification metadata."""
    if (record_state in ("deactivated", "all") or include_inactive) and not ctx.has_permission("documents.deactivate"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only authorized Section Managers can inspect deactivated documents.",
        )

    base_stmt = (
        select(Document, Section, DocumentType, Project)
        .join(Section, Document.section_id == Section.id)
        .join(DocumentType, Document.document_type_id == DocumentType.id)
        .outerjoin(Project, Document.primary_project_id == Project.id)
    )
    base_stmt = apply_document_access_filter(base_stmt, ctx, db)

    if record_state == "flagged":
        base_stmt = base_stmt.where(
            Document.is_active.is_(True),
            Document.is_flagged_mistaken.is_(True),
        )
    elif record_state == "deactivated":
        base_stmt = base_stmt.where(Document.is_active.is_(False))
    elif record_state == "active" and not include_inactive:
        base_stmt = base_stmt.where(Document.is_active.is_(True))
    if ec_year is not None:
        base_stmt = base_stmt.where(Document.ec_year == ec_year)
    if section_id is not None:
        base_stmt = base_stmt.where(Document.section_id == section_id)
    if document_type_id is not None:
        base_stmt = base_stmt.where(Document.document_type_id == document_type_id)
    if confidentiality_level is not None:
        base_stmt = base_stmt.where(Document.confidentiality_level == confidentiality_level)
    if digitization_status is not None:
        base_stmt = base_stmt.where(Document.digitization_status == digitization_status)
    if project_id is not None:
        base_stmt = base_stmt.where(
            or_(
                Document.primary_project_id == project_id,
                Document.id.in_(
                    select(DocumentProject.document_id).where(DocumentProject.project_id == project_id)
                ),
            )
        )
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        base_stmt = base_stmt.where(
            or_(
                Document.title.ilike(pattern),
                Document.document_uid.ilike(pattern),
                Document.reference_number.ilike(pattern),
                Document.canonical_name.ilike(pattern),
            )
        )

    total = db.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    rows = db.execute(
        base_stmt.order_by(Document.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    doc_ids = [doc.id for doc, _, _, _ in rows]
    file_counts: dict[uuid.UUID, int] = {}
    ocr_statuses: dict[uuid.UUID, OCRStatus] = {}
    if doc_ids:
        for d_id, cnt in db.execute(
            select(DocumentFile.document_id, func.count(DocumentFile.id))
            .where(DocumentFile.document_id.in_(doc_ids))
            .group_by(DocumentFile.document_id)
        ).all():
            file_counts[d_id] = cnt

        ocr_priority = {
            OCRStatus.FAILED: 0,
            OCRStatus.REQUIRES_REVIEW: 1,
            OCRStatus.PROCESSING: 2,
            OCRStatus.PENDING: 3,
            OCRStatus.COMPLETED: 4,
        }
        for d_id, st in db.execute(
            select(OCRResult.document_id, OCRResult.status)
            .where(OCRResult.document_id.in_(doc_ids))
        ).all():
            existing = ocr_statuses.get(d_id)
            if existing is None or ocr_priority.get(st, 99) < ocr_priority.get(existing, 99):
                ocr_statuses[d_id] = st

    items = [
        DocumentListItem(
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
            ocr_status=ocr_statuses.get(doc.id),
            file_count=file_counts.get(doc.id, 0),
            is_active=doc.is_active,
            is_flagged_mistaken=doc.is_flagged_mistaken,
            mistaken_reason=doc.mistaken_reason,
            flagged_at=doc.flagged_at,
            created_at=doc.created_at,
        )
        for doc, sec, dt, proj in rows
    ]

    return DocumentListResponse(items=items, total=total, page=page, page_size=page_size)


@router.post("", response_model=DocumentDetailOut, status_code=status.HTTP_201_CREATED)
async def upload_document(
    request: Request,
    background_tasks: BackgroundTasks,
    files: Annotated[list[UploadFile], File(...)],
    title: Annotated[str, Form(...)],
    ethiopian_year_id: Annotated[uuid.UUID, Form(...)],
    section_id: Annotated[uuid.UUID, Form(...)],
    document_type_id: Annotated[uuid.UUID, Form(...)],
    confidentiality_level: Annotated[ConfidentialityLevel, Form()] = ConfidentialityLevel.INTERNAL,
    primary_project_id: Annotated[uuid.UUID | None, Form()] = None,
    project_ids: Annotated[list[uuid.UUID] | None, Form()] = None,
    reference_number: Annotated[str | None, Form()] = None,
    description: Annotated[str | None, Form()] = None,
    ec_month: Annotated[int | None, Form()] = None,
    ec_day: Annotated[int | None, Form()] = None,
    gregorian_date: Annotated[date | None, Form()] = None,
    canonical_name: Annotated[str | None, Form()] = None,
    language_hint: Annotated[str, Form()] = "eng+amh",
    ctx: UserContext = Depends(require_permission("documents.upload")),
    db: Session = Depends(get_db),
):
    """Upload one or more PDF/image files, register classification metadata, and queue OCR."""
    if not files:
        raise HTTPException(status_code=400, detail="At least one PDF or image file is required.")
    clean_title = title.strip()
    if not clean_title:
        raise HTTPException(status_code=400, detail="Document title is required.")

    year_obj = db.scalar(select(EthiopianYear).where(EthiopianYear.id == ethiopian_year_id))
    if not year_obj:
        raise HTTPException(status_code=404, detail="Selected Ethiopian year does not exist.")

    section = db.scalar(select(Section).where(Section.id == section_id, Section.is_active.is_(True)))
    if not section:
        raise HTTPException(status_code=404, detail="Selected active section does not exist.")

    if not ctx.has_permission("documents.view_all") and section.id not in ctx.section_ids:
        raise HTTPException(status_code=403, detail="You can only upload documents to your assigned sections.")

    doc_type = db.scalar(select(DocumentType).where(DocumentType.id == document_type_id, DocumentType.is_active.is_(True)))
    if not doc_type:
        raise HTTPException(status_code=404, detail="Selected active document type does not exist.")

    linked_project_ids: list[uuid.UUID] = []
    if primary_project_id:
        linked_project_ids.append(primary_project_id)
    if project_ids:
        for pid in project_ids:
            if pid not in linked_project_ids:
                linked_project_ids.append(pid)

    primary_project: Project | None = None
    if linked_project_ids:
        proj_rows = _validate_projects_belong_to_section(db, linked_project_ids, section)
        if primary_project_id:
            primary_project = next((p for p in proj_rows if p.id == primary_project_id), None)
        else:
            primary_project = proj_rows[0]

    doc_uid = _generate_document_uid(db, year_obj.year_ec, section.code)
    seq_token = doc_uid.rsplit("-", 1)[-1]
    resolved_canonical_name = (
        sanitize_canonical_name(canonical_name)
        if canonical_name and canonical_name.strip()
        else build_canonical_name(
            ec_year=year_obj.year_ec,
            section_code=section.code,
            project_code=primary_project.code if primary_project else None,
            document_type_code=doc_type.code,
            reference_number=reference_number,
            fallback_seq=seq_token,
        )
    )

    resolved_ec_year = year_obj.year_ec
    resolved_ec_month = ec_month
    resolved_ec_day = ec_day
    resolved_gregorian = gregorian_date

    if resolved_ec_month and resolved_ec_day and resolved_gregorian is None:
        try:
            resolved_gregorian = ec_to_gregorian(resolved_ec_year, resolved_ec_month, resolved_ec_day)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    elif resolved_gregorian is not None and (resolved_ec_month is None or resolved_ec_day is None):
        ec_y, ec_m, ec_d = gregorian_to_ec(resolved_gregorian)
        resolved_ec_month = ec_m
        resolved_ec_day = ec_d
        if ec_y != year_obj.year_ec:
            matched_yr = db.scalar(select(EthiopianYear).where(EthiopianYear.year_ec == ec_y))
            if matched_yr:
                year_obj = matched_yr
                resolved_ec_year = ec_y

    document = Document(
        document_uid=doc_uid,
        canonical_name=resolved_canonical_name,
        title=clean_title,
        reference_number=reference_number.strip() if reference_number and reference_number.strip() else None,
        description=description.strip() if description and description.strip() else None,
        ethiopian_year_id=year_obj.id,
        ec_year=resolved_ec_year,
        ec_month=resolved_ec_month,
        ec_day=resolved_ec_day,
        gregorian_date=resolved_gregorian,
        section_id=section.id,
        primary_project_id=primary_project.id if primary_project else None,
        document_type_id=doc_type.id,
        confidentiality_level=confidentiality_level,
        digitization_status=DigitizationStatus.UPLOADED,
        is_active=True,
        created_by=ctx.user.id,
    )
    db.add(document)
    db.flush()

    for pid in linked_project_ids:
        db.add(DocumentProject(document_id=document.id, project_id=pid))

    saved_paths = []
    try:
        for index, upload in enumerate(files):
            saved = await save_immutable_upload(
                upload,
                ec_year=year_obj.year_ec,
                section_code=section.code,
                canonical_stem=resolved_canonical_name,
            )
            saved_paths.append(saved["storage_path"])
            doc_file = DocumentFile(
                document_id=document.id,
                original_filename=saved["original_filename"],
                stored_filename=saved["stored_filename"],
                storage_path=saved["storage_path"],
                mime_type=saved["mime_type"],
                file_size_bytes=saved["file_size_bytes"],
                sha256_checksum=saved["sha256_checksum"],
                page_count=saved["page_count"],
                is_primary=(index == 0),
                uploaded_by=ctx.user.id,
            )
            db.add(doc_file)
            db.flush()

            safe_lang = language_hint if language_hint in ("eng+amh", "eng", "amh") else "eng+amh"
            ocr_row = OCRResult(
                document_id=document.id,
                document_file_id=doc_file.id,
                status=OCRStatus.PENDING,
                language_hint=safe_lang,
            )
            update_ocr_search_vector(db, ocr_row, document)
            db.add(ocr_row)
    except Exception:
        db.rollback()
        for rel in saved_paths:
            try:
                resolve_storage_path(rel).unlink(missing_ok=True)
            except Exception:
                pass
        raise

    record_audit(
        db,
        action="DOCUMENT_UPLOADED",
        entity_type="document",
        user_id=ctx.user.id,
        entity_id=document.id,
        document_id=document.id,
        details={
            "document_uid": document.document_uid,
            "canonical_name": document.canonical_name,
            "file_count": len(files),
        },
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(document)
    background_tasks.add_task(run_background_ocr_for_document, document.id)

    caps = evaluate_document_access(db, ctx, document, section)
    return _document_to_detail(db, document, section, caps)


@router.get("/{document_id}", response_model=DocumentDetailOut)
def get_document(
    document_id: uuid.UUID,
    request: Request,
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    document, section, caps = _load_authorized_document(db, ctx, document_id)
    record_audit(
        db,
        action="DOCUMENT_VIEWED",
        entity_type="document",
        user_id=ctx.user.id,
        entity_id=document.id,
        document_id=document.id,
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return _document_to_detail(db, document, section, caps)


@router.patch("/{document_id}", response_model=DocumentDetailOut)
def update_document_metadata(
    document_id: uuid.UUID,
    payload: DocumentMetadataUpdate,
    request: Request,
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    document, section, caps = _load_authorized_document(db, ctx, document_id)
    if not caps.can_edit_metadata:
        raise HTTPException(status_code=403, detail="You do not have permission to edit document metadata.")

    if payload.title is not None:
        document.title = payload.title.strip()
    if payload.reference_number is not None:
        document.reference_number = payload.reference_number.strip() or None
    if payload.description is not None:
        document.description = payload.description.strip() or None

    if payload.ethiopian_year_id is not None:
        year_obj = db.scalar(select(EthiopianYear).where(EthiopianYear.id == payload.ethiopian_year_id))
        if not year_obj:
            raise HTTPException(status_code=404, detail="Ethiopian year not found.")
        document.ethiopian_year_id = year_obj.id
        document.ec_year = year_obj.year_ec

    if payload.ec_month is not None:
        document.ec_month = payload.ec_month
    if payload.ec_day is not None:
        document.ec_day = payload.ec_day
    if payload.gregorian_date is not None:
        document.gregorian_date = payload.gregorian_date

    if (
        payload.gregorian_date is not None
        and payload.ec_month is None
        and payload.ec_day is None
    ):
        ec_y, ec_m, ec_d = gregorian_to_ec(payload.gregorian_date)
        document.ec_month = ec_m
        document.ec_day = ec_d
        matched_yr = db.scalar(select(EthiopianYear).where(EthiopianYear.year_ec == ec_y))
        if matched_yr:
            document.ethiopian_year_id = matched_yr.id
            document.ec_year = ec_y
    elif document.ec_month and document.ec_day and (
        payload.ethiopian_year_id is not None or payload.ec_month is not None or payload.ec_day is not None
    ) and payload.gregorian_date is None:
        try:
            document.gregorian_date = ec_to_gregorian(document.ec_year, document.ec_month, document.ec_day)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    if payload.section_id is not None:
        target_sec = db.scalar(select(Section).where(Section.id == payload.section_id))
        if not target_sec:
            raise HTTPException(status_code=404, detail="Section not found.")
        document.section_id = target_sec.id
        section = target_sec

    if payload.document_type_id is not None:
        dt = db.scalar(select(DocumentType).where(DocumentType.id == payload.document_type_id))
        if not dt:
            raise HTTPException(status_code=404, detail="Document type not found.")
        document.document_type_id = dt.id

    if payload.confidentiality_level is not None:
        document.confidentiality_level = payload.confidentiality_level
    if payload.digitization_status is not None:
        document.digitization_status = payload.digitization_status

    if payload.project_ids is not None or payload.primary_project_id is not None:
        ids: list[uuid.UUID] = []
        if payload.primary_project_id:
            ids.append(payload.primary_project_id)
        for pid in payload.project_ids or []:
            if pid not in ids:
                ids.append(pid)
        _validate_projects_belong_to_section(db, ids, section)
        db.execute(delete(DocumentProject).where(DocumentProject.document_id == document.id))
        for pid in ids:
            db.add(DocumentProject(document_id=document.id, project_id=pid))
        document.primary_project_id = payload.primary_project_id or (ids[0] if ids else None)
    elif payload.section_id is not None:
        # Ensure existing linked projects match the new section if section changed without updating projects
        existing_pids = list(
            db.scalars(select(DocumentProject.project_id).where(DocumentProject.document_id == document.id)).all()
        )
        if document.primary_project_id and document.primary_project_id not in existing_pids:
            existing_pids.append(document.primary_project_id)
        _validate_projects_belong_to_section(db, existing_pids, section)

    doc_type = db.scalar(select(DocumentType).where(DocumentType.id == document.document_type_id))
    primary_project = (
        db.scalar(select(Project).where(Project.id == document.primary_project_id))
        if document.primary_project_id
        else None
    )
    seq_token = document.document_uid.rsplit("-", 1)[-1]
    if payload.canonical_name is not None and payload.canonical_name.strip():
        document.canonical_name = sanitize_canonical_name(payload.canonical_name)
    else:
        document.canonical_name = build_canonical_name(
            ec_year=document.ec_year,
            section_code=section.code,
            project_code=primary_project.code if primary_project else None,
            document_type_code=doc_type.code if doc_type else "OTHER",
            reference_number=document.reference_number,
            fallback_seq=seq_token,
        )

    for ocr_row in db.scalars(select(OCRResult).where(OCRResult.document_id == document.id)).all():
        update_ocr_search_vector(db, ocr_row, document)

    record_audit(
        db,
        action="METADATA_UPDATED",
        entity_type="document",
        user_id=ctx.user.id,
        entity_id=document.id,
        document_id=document.id,
        details={"canonical_name": document.canonical_name, "title": document.title},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(document)

    caps = evaluate_document_access(db, ctx, document, section)
    return _document_to_detail(db, document, section, caps)


@router.post("/{document_id}/flag-mistaken", response_model=DocumentDetailOut)
def flag_document_mistaken(
    document_id: uuid.UUID,
    payload: MistakenFlagRequest,
    request: Request,
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Allow Records Officers or Section Managers to flag a mistaken upload with a reason."""
    document, section, caps = _load_authorized_document(db, ctx, document_id)
    if not caps.can_flag_mistaken:
        raise HTTPException(status_code=403, detail="You do not have permission to flag mistaken uploads.")
    if not document.is_active:
        raise HTTPException(status_code=400, detail="Deactivated documents cannot be flagged.")

    clean_reason = payload.reason.strip()
    if len(clean_reason) < 3:
        raise HTTPException(status_code=400, detail="Please provide a clear reason (at least 3 characters).")

    document.is_flagged_mistaken = True
    document.mistaken_reason = clean_reason
    document.flagged_by = ctx.user.id
    document.flagged_at = datetime.now(timezone.utc)

    record_audit(
        db,
        action="DOCUMENT_FLAGGED_MISTAKEN",
        entity_type="document",
        user_id=ctx.user.id,
        entity_id=document.id,
        document_id=document.id,
        details={"reason": clean_reason},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(document)
    caps = evaluate_document_access(db, ctx, document, section)
    return _document_to_detail(db, document, section, caps)


@router.post("/{document_id}/clear-mistaken-flag", response_model=DocumentDetailOut)
def clear_mistaken_flag(
    document_id: uuid.UUID,
    request: Request,
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Clear a mistaken-upload flag after review."""
    document, section, caps = _load_authorized_document(db, ctx, document_id)
    if not (caps.can_flag_mistaken or caps.can_deactivate):
        raise HTTPException(status_code=403, detail="You do not have permission to clear mistaken flags.")

    prev_reason = document.mistaken_reason
    document.is_flagged_mistaken = False
    document.mistaken_reason = None
    document.flagged_by = None
    document.flagged_at = None

    record_audit(
        db,
        action="DOCUMENT_MISTAKEN_FLAG_CLEARED",
        entity_type="document",
        user_id=ctx.user.id,
        entity_id=document.id,
        document_id=document.id,
        details={"previous_reason": prev_reason},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(document)
    caps = evaluate_document_access(db, ctx, document, section)
    return _document_to_detail(db, document, section, caps)


@router.post("/{document_id}/deactivate", response_model=DocumentDetailOut, status_code=status.HTTP_200_OK)
def deactivate_document(
    document_id: uuid.UUID,
    request: Request,
    payload: DocumentDeactivateRequest | None = Body(default=None),
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Controlled soft-deactivation by Section Manager preserving underlying historical files."""
    document, section, caps = _load_authorized_document(db, ctx, document_id)
    if not caps.can_deactivate:
        raise HTTPException(status_code=403, detail="You do not have permission to deactivate documents.")

    reason_text = payload.reason.strip() if payload and payload.reason else document.mistaken_reason
    document.is_active = False
    document.deactivated_by = ctx.user.id
    document.deactivated_at = datetime.now(timezone.utc)
    document.deactivation_reason = reason_text or "Deactivated by Section Manager"

    record_audit(
        db,
        action="DOCUMENT_DEACTIVATED",
        entity_type="document",
        user_id=ctx.user.id,
        entity_id=document.id,
        document_id=document.id,
        details={"reason": document.deactivation_reason},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(document)
    caps = evaluate_document_access(db, ctx, document, section)
    return _document_to_detail(db, document, section, caps)


@router.post("/{document_id}/restore", response_model=DocumentDetailOut, status_code=status.HTTP_200_OK)
def restore_document(
    document_id: uuid.UUID,
    request: Request,
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Restore a previously deactivated document (Section Manager only)."""
    document, section, caps = _load_authorized_document(db, ctx, document_id)
    if not caps.can_deactivate:
        raise HTTPException(status_code=403, detail="You do not have permission to restore documents.")

    document.is_active = True
    document.deactivated_by = None
    document.deactivated_at = None
    document.deactivation_reason = None
    document.is_flagged_mistaken = False
    document.mistaken_reason = None
    document.flagged_by = None
    document.flagged_at = None

    record_audit(
        db,
        action="DOCUMENT_RESTORED",
        entity_type="document",
        user_id=ctx.user.id,
        entity_id=document.id,
        document_id=document.id,
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(document)
    caps = evaluate_document_access(db, ctx, document, section)
    return _document_to_detail(db, document, section, caps)


@router.get("/{document_id}/files/{file_id}/preview")
def preview_document_file(
    document_id: uuid.UUID,
    file_id: uuid.UUID,
    page: int = Query(default=1, ge=1),
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Stream file for inline PDF.js or image preview without altering the stored original."""
    document, _, _ = _load_authorized_document(db, ctx, document_id)
    doc_file = db.scalar(
        select(DocumentFile).where(
            DocumentFile.id == file_id,
            DocumentFile.document_id == document.id,
        )
    )
    if not doc_file:
        raise HTTPException(status_code=404, detail="Document file not found.")

    abs_path = resolve_storage_path(doc_file.storage_path)

    # Browsers do not natively render TIFF in <img> tags; render selected TIFF frame to PNG for preview only.
    if doc_file.mime_type == "image/tiff":
        from PIL import Image, ImageOps

        try:
            with Image.open(abs_path) as img:
                frame_idx = min(max(page - 1, 0), getattr(img, "n_frames", 1) - 1)
                img.seek(frame_idx)
                upright = ImageOps.exif_transpose(img.copy())
                buf = io.BytesIO()
                upright.convert("RGB").save(buf, format="PNG")
                buf.seek(0)
        except Exception:
            raise HTTPException(status_code=400, detail="Unable to render TIFF preview.")
        return StreamingResponse(buf, media_type="image/png")

    return FileResponse(
        path=abs_path,
        media_type=doc_file.mime_type,
        headers={
            "Content-Disposition": f'inline; filename="{doc_file.stored_filename}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/{document_id}/files/{file_id}/download")
def download_document_file(
    document_id: uuid.UUID,
    file_id: uuid.UUID,
    request: Request,
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Download original untouched document file if permitted and record audit entry."""
    document, _, caps = _load_authorized_document(db, ctx, document_id)
    if not caps.can_download:
        raise HTTPException(status_code=403, detail="You are not permitted to download this document.")

    doc_file = db.scalar(
        select(DocumentFile).where(
            DocumentFile.id == file_id,
            DocumentFile.document_id == document.id,
        )
    )
    if not doc_file:
        raise HTTPException(status_code=404, detail="Document file not found.")

    abs_path = resolve_storage_path(doc_file.storage_path)
    record_audit(
        db,
        action="DOCUMENT_DOWNLOADED",
        entity_type="document_file",
        user_id=ctx.user.id,
        entity_id=doc_file.id,
        document_id=document.id,
        details={"original_filename": doc_file.original_filename},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()

    ext = Path(doc_file.original_filename).suffix or Path(doc_file.stored_filename).suffix
    download_name = f"{document.canonical_name}{ext}" if document.canonical_name else doc_file.original_filename

    return FileResponse(
        path=abs_path,
        media_type=doc_file.mime_type,
        filename=download_name,
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.get("/{document_id}/access", response_model=list[DocumentAccessGrantOut])
def list_document_access_grants(
    document_id: uuid.UUID,
    ctx: UserContext = Depends(require_permission("users.manage", "documents.view_all", "documents.edit_metadata")),
    db: Session = Depends(get_db),
):
    if not db.scalar(select(Document.id).where(Document.id == document_id)):
        raise HTTPException(status_code=404, detail="Document not found.")

    rows = db.execute(
        select(DocumentAccessPermission, User, Role)
        .outerjoin(User, DocumentAccessPermission.user_id == User.id)
        .outerjoin(Role, DocumentAccessPermission.role_id == Role.id)
        .where(DocumentAccessPermission.document_id == document_id)
        .order_by(DocumentAccessPermission.created_at.desc())
    ).all()

    return [
        DocumentAccessGrantOut(
            id=g.id,
            document_id=g.document_id,
            user_id=g.user_id,
            username=u.username if u else None,
            role_id=g.role_id,
            role_name=r.name if r else None,
            can_view=g.can_view,
            can_download=g.can_download,
            can_edit_metadata=g.can_edit_metadata,
            can_verify_ocr=g.can_verify_ocr,
            created_at=g.created_at,
        )
        for g, u, r in rows
    ]


@router.post("/{document_id}/access", response_model=DocumentAccessGrantOut, status_code=status.HTTP_201_CREATED)
def grant_document_access(
    document_id: uuid.UUID,
    payload: DocumentAccessGrantCreate,
    request: Request,
    ctx: UserContext = Depends(require_permission("users.manage", "documents.view_all")),
    db: Session = Depends(get_db),
):
    if not payload.user_id and not payload.role_id:
        raise HTTPException(status_code=400, detail="Specify either user_id or role_id.")
    if not db.scalar(select(Document.id).where(Document.id == document_id)):
        raise HTTPException(status_code=404, detail="Document not found.")

    grant = DocumentAccessPermission(
        document_id=document_id,
        user_id=payload.user_id,
        role_id=payload.role_id,
        can_view=payload.can_view,
        can_download=payload.can_download,
        can_edit_metadata=payload.can_edit_metadata,
        can_verify_ocr=payload.can_verify_ocr,
        granted_by=ctx.user.id,
    )
    db.add(grant)
    db.flush()

    record_audit(
        db,
        action="PERMISSION_CHANGE",
        entity_type="document_access_permission",
        user_id=ctx.user.id,
        entity_id=grant.id,
        document_id=document_id,
        details={
            "target_user_id": str(payload.user_id) if payload.user_id else None,
            "target_role_id": str(payload.role_id) if payload.role_id else None,
            "can_view": payload.can_view,
            "can_download": payload.can_download,
        },
        ip_address=request.client.host if request.client else None,
    )
    db.commit()

    user = db.scalar(select(User).where(User.id == grant.user_id)) if grant.user_id else None
    role = db.scalar(select(Role).where(Role.id == grant.role_id)) if grant.role_id else None
    return DocumentAccessGrantOut(
        id=grant.id,
        document_id=grant.document_id,
        user_id=grant.user_id,
        username=user.username if user else None,
        role_id=grant.role_id,
        role_name=role.name if role else None,
        can_view=grant.can_view,
        can_download=grant.can_download,
        can_edit_metadata=grant.can_edit_metadata,
        can_verify_ocr=grant.can_verify_ocr,
        created_at=grant.created_at,
    )


@router.delete("/{document_id}/access/{grant_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_document_access(
    document_id: uuid.UUID,
    grant_id: uuid.UUID,
    request: Request,
    ctx: UserContext = Depends(require_permission("users.manage", "documents.view_all")),
    db: Session = Depends(get_db),
):
    grant = db.scalar(
        select(DocumentAccessPermission).where(
            DocumentAccessPermission.id == grant_id,
            DocumentAccessPermission.document_id == document_id,
        )
    )
    if not grant:
        raise HTTPException(status_code=404, detail="Access grant not found.")

    record_audit(
        db,
        action="PERMISSION_CHANGE",
        entity_type="document_access_permission",
        user_id=ctx.user.id,
        entity_id=grant.id,
        document_id=document_id,
        details={"revoked": True},
        ip_address=request.client.host if request.client else None,
    )
    db.delete(grant)
    db.commit()


@router.post("/register-physical", response_model=DocumentDetailOut, status_code=status.HTTP_201_CREATED)
def register_physical_document(
    payload: PhysicalDocumentRegister,
    request: Request,
    ctx: UserContext = Depends(require_permission("documents.upload")),
    db: Session = Depends(get_db),
):
    """Register a physical archive document (Identified/Scanned) prior to file upload."""
    year_obj = db.scalar(select(EthiopianYear).where(EthiopianYear.id == payload.ethiopian_year_id))
    if not year_obj:
        raise HTTPException(status_code=404, detail="Ethiopian year not found.")

    section = db.scalar(select(Section).where(Section.id == payload.section_id, Section.is_active.is_(True)))
    if not section:
        raise HTTPException(status_code=404, detail="Active section not found.")
    if not ctx.has_permission("documents.view_all") and section.id not in ctx.section_ids:
        raise HTTPException(status_code=403, detail="Cannot register records in an unassigned section.")

    doc_type = db.scalar(select(DocumentType).where(DocumentType.id == payload.document_type_id, DocumentType.is_active.is_(True)))
    if not doc_type:
        raise HTTPException(status_code=404, detail="Active document type not found.")

    primary_project: Project | None = None
    if payload.primary_project_id:
        primary_project = _validate_projects_belong_to_section(
            db, [payload.primary_project_id], section
        )[0]

    doc_uid = _generate_document_uid(db, year_obj.year_ec, section.code)
    seq_token = doc_uid.rsplit("-", 1)[-1]
    canonical_name = build_canonical_name(
        ec_year=year_obj.year_ec,
        section_code=section.code,
        project_code=primary_project.code if primary_project else None,
        document_type_code=doc_type.code,
        reference_number=payload.reference_number,
        fallback_seq=seq_token,
    )

    document = Document(
        document_uid=doc_uid,
        canonical_name=canonical_name,
        title=payload.title.strip(),
        reference_number=payload.reference_number.strip() if payload.reference_number else None,
        description=payload.description.strip() if payload.description else None,
        ethiopian_year_id=year_obj.id,
        ec_year=year_obj.year_ec,
        section_id=section.id,
        primary_project_id=primary_project.id if primary_project else None,
        document_type_id=doc_type.id,
        confidentiality_level=payload.confidentiality_level,
        digitization_status=payload.digitization_status,
        is_active=True,
        created_by=ctx.user.id,
    )
    db.add(document)
    db.flush()

    if primary_project:
        db.add(DocumentProject(document_id=document.id, project_id=primary_project.id))

    record_audit(
        db,
        action="PHYSICAL_DOCUMENT_REGISTERED",
        entity_type="document",
        user_id=ctx.user.id,
        entity_id=document.id,
        document_id=document.id,
        details={"document_uid": document.document_uid, "status": document.digitization_status.value},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(document)

    caps = evaluate_document_access(db, ctx, document, section)
    return _document_to_detail(db, document, section, caps)


@router.post("/{document_id}/apply-date", response_model=DocumentDetailOut)
def apply_detected_document_date(
    document_id: uuid.UUID,
    payload: ApplyDocumentDateRequest,
    request: Request,
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Apply an OCR-detected or converted Ethiopian/Gregorian date to document metadata."""
    document, section, caps = _load_authorized_document(db, ctx, document_id)
    if not caps.can_edit_metadata:
        raise HTTPException(status_code=403, detail="You do not have permission to edit document metadata.")

    if payload.calendar == "EC":
        if not (payload.ec_year and payload.ec_month and payload.ec_day):
            raise HTTPException(status_code=400, detail="ec_year, ec_month, and ec_day are required for E.C. date.")
        try:
            greg_date = ec_to_gregorian(payload.ec_year, payload.ec_month, payload.ec_day)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        ec_y, ec_m, ec_d = payload.ec_year, payload.ec_month, payload.ec_day
    else:
        if not payload.gregorian_date:
            raise HTTPException(status_code=400, detail="gregorian_date is required for G.C. date.")
        greg_date = payload.gregorian_date
        ec_y, ec_m, ec_d = gregorian_to_ec(greg_date)

    year_obj = db.scalar(select(EthiopianYear).where(EthiopianYear.year_ec == ec_y))
    if not year_obj:
        year_obj = EthiopianYear(year_ec=ec_y, label=f"{ec_y} E.C.", is_active=True)
        db.add(year_obj)
        db.flush()

    document.ethiopian_year_id = year_obj.id
    document.ec_year = ec_y
    document.ec_month = ec_m
    document.ec_day = ec_d
    document.gregorian_date = greg_date

    for ocr_row in db.scalars(select(OCRResult).where(OCRResult.document_id == document.id)).all():
        update_ocr_search_vector(db, ocr_row, document)

    record_audit(
        db,
        action="METADATA_UPDATED",
        entity_type="document",
        user_id=ctx.user.id,
        entity_id=document.id,
        document_id=document.id,
        details={
            "applied_calendar": payload.calendar,
            "ec_date": f"{ec_d:02d}/{ec_m:02d}/{ec_y}",
            "gregorian_date": greg_date.isoformat(),
        },
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(document)

    caps = evaluate_document_access(db, ctx, document, section)
    return _document_to_detail(db, document, section, caps)
