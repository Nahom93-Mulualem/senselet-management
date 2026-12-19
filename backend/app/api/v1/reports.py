import csv
import io
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import Select, case, func, select
from sqlalchemy.orm import Session

from app.core.auth import UserContext, get_current_user, require_permission
from app.db.models import (
    AuditLog,
    DigitizationStatus,
    Document,
    DocumentFile,
    OCRResult,
    OCRStatus,
    Project,
    Section,
    User,
)
from app.db.session import get_db
from app.schemas.reports import (
    AuditLogItemOut,
    AuditLogListResponse,
    DashboardSummaryOut,
    DigitizationProgressRow,
    DigitizationReportOut,
    ProjectCountItem,
    RecentActivityItem,
    SectionCountItem,
    YearCountItem,
)

router = APIRouter(tags=["Dashboards, Reports & Audit"])


def _apply_reporting_scope(stmt: Select, ctx: UserContext) -> tuple[Select, str]:
    """Scope dashboard and report aggregates to organization-wide or user's assigned sections."""
    if ctx.has_permission("reports.org") or ctx.has_permission("documents.view_all"):
        return stmt, "organization"

    if ctx.section_ids:
        return stmt.where(Document.section_id.in_(ctx.section_ids)), "section"

    # User with no assigned sections sees empty section scope
    return stmt.where(Document.section_id.is_(None)), "section"


@router.get("/dashboard", response_model=DashboardSummaryOut)
def get_dashboard(
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return organization-wide (CEO/IT Admin) or section-specific (Manager/Officer) dashboard metrics."""
    base_docs = select(Document).where(Document.is_active.is_(True))
    scoped_docs, scope = _apply_reporting_scope(base_docs, ctx)
    doc_ids_subq = scoped_docs.with_only_columns(Document.id.label("doc_id")).subquery()

    total_registered = db.scalar(select(func.count()).select_from(doc_ids_subq)) or 0

    total_scanned_or_uploaded = (
        db.scalar(
            select(func.count(Document.id)).where(
                Document.id.in_(select(doc_ids_subq.c.doc_id)),
                Document.digitization_status != DigitizationStatus.IDENTIFIED,
            )
        )
        or 0
    )

    pending_ocr = (
        db.scalar(
            select(func.count(func.distinct(OCRResult.document_id))).where(
                OCRResult.document_id.in_(select(doc_ids_subq.c.doc_id)),
                OCRResult.status.in_([OCRStatus.PENDING, OCRStatus.PROCESSING]),
            )
        )
        or 0
    )

    requiring_verification = (
        db.scalar(
            select(func.count(func.distinct(OCRResult.document_id))).where(
                OCRResult.document_id.in_(select(doc_ids_subq.c.doc_id)),
                OCRResult.status == OCRStatus.REQUIRES_REVIEW,
            )
        )
        or 0
    )

    verified_count = (
        db.scalar(
            select(func.count(Document.id)).where(
                Document.id.in_(select(doc_ids_subq.c.doc_id)),
                Document.digitization_status.in_(
                    [DigitizationStatus.VERIFIED, DigitizationStatus.ARCHIVED]
                ),
            )
        )
        or 0
    )

    completion_pct = round((verified_count / total_registered) * 100.0, 1) if total_registered else 0.0

    # Breakdown by Ethiopian year
    by_year_rows = db.execute(
        select(Document.ec_year, func.count(Document.id))
        .where(Document.id.in_(select(doc_ids_subq.c.doc_id)))
        .group_by(Document.ec_year)
        .order_by(Document.ec_year.asc())
    ).all()
    by_year = [
        YearCountItem(ec_year=yr, label=f"{yr} E.C.", count=cnt)
        for yr, cnt in by_year_rows
    ]

    # Breakdown by section
    by_sec_rows = db.execute(
        select(Section.id, Section.code, Section.name, func.count(Document.id))
        .join(Document, Document.section_id == Section.id)
        .where(Document.id.in_(select(doc_ids_subq.c.doc_id)))
        .group_by(Section.id, Section.code, Section.name)
        .order_by(func.count(Document.id).desc())
    ).all()
    by_section = [
        SectionCountItem(section_id=sid, section_code=scode, section_name=sname, count=cnt)
        for sid, scode, sname, cnt in by_sec_rows
    ]

    # Breakdown by project
    by_proj_rows = db.execute(
        select(Project.id, Project.code, Project.name, Section.code, Section.name, func.count(Document.id))
        .join(Document, Document.primary_project_id == Project.id)
        .join(Section, Project.section_id == Section.id)
        .where(Document.id.in_(select(doc_ids_subq.c.doc_id)))
        .group_by(Project.id, Project.code, Project.name, Section.code, Section.name)
        .order_by(func.count(Document.id).desc())
        .limit(12)
    ).all()
    by_project = [
        ProjectCountItem(
            project_id=pid,
            project_code=pcode,
            project_name=pname,
            section_code=scode,
            section_name=sname,
            count=cnt,
        )
        for pid, pcode, pname, scode, sname, cnt in by_proj_rows
    ]

    # Breakdown by digitization status
    by_status: dict[str, int] = {st.value: 0 for st in DigitizationStatus}
    for st_val, cnt in db.execute(
        select(Document.digitization_status, func.count(Document.id))
        .where(Document.id.in_(select(doc_ids_subq.c.doc_id)))
        .group_by(Document.digitization_status)
    ).all():
        by_status[st_val.value] = cnt

    # Recent activity feed (scoped to org if audit.view/reports.org, otherwise own/section doc events)
    act_stmt = (
        select(AuditLog, User)
        .outerjoin(User, AuditLog.user_id == User.id)
        .order_by(AuditLog.created_at.desc())
        .limit(12)
    )
    if not ctx.has_any_permission("audit.view", "reports.org"):
        act_stmt = act_stmt.where(
            (AuditLog.document_id.in_(select(doc_ids_subq.c.doc_id)))
            | (AuditLog.user_id == ctx.user.id)
        )

    recent_activities = [
        RecentActivityItem(
            id=log.id,
            action=log.action,
            entity_type=log.entity_type,
            entity_id=log.entity_id,
            document_id=log.document_id,
            actor_username=u.username if u else None,
            actor_name=u.full_name if u else "System",
            created_at=log.created_at,
        )
        for log, u in db.execute(act_stmt).all()
    ]

    return DashboardSummaryOut(
        scope=scope,
        total_registered_documents=total_registered,
        total_scanned_or_uploaded=total_scanned_or_uploaded,
        documents_pending_ocr=pending_ocr,
        documents_requiring_verification=requiring_verification,
        documents_verified=verified_count,
        digitization_completion_pct=completion_pct,
        by_year=by_year,
        by_section=by_section,
        by_project=by_project,
        by_digitization_status=by_status,
        recent_activities=recent_activities,
    )


def _compute_digitization_rows(
    db: Session,
    ctx: UserContext,
    *,
    ec_year: int | None,
    section_id: uuid.UUID | None,
) -> tuple[str, list[DigitizationProgressRow]]:
    stmt = (
        select(
            Document.ec_year,
            Section.id,
            Section.code,
            Section.name,
            func.count(Document.id).label("total_identified"),
            func.sum(
                case(
                    (Document.digitization_status != DigitizationStatus.IDENTIFIED, 1),
                    else_=0,
                )
            ).label("scanned_count"),
            func.sum(
                case(
                    (
                        Document.digitization_status.in_(
                            [
                                DigitizationStatus.UPLOADED,
                                DigitizationStatus.OCR_COMPLETED,
                                DigitizationStatus.VERIFIED,
                                DigitizationStatus.ARCHIVED,
                            ]
                        ),
                        1,
                    ),
                    else_=0,
                )
            ).label("uploaded_count"),
            func.sum(
                case(
                    (
                        Document.digitization_status.in_(
                            [
                                DigitizationStatus.OCR_COMPLETED,
                                DigitizationStatus.VERIFIED,
                                DigitizationStatus.ARCHIVED,
                            ]
                        ),
                        1,
                    ),
                    else_=0,
                )
            ).label("ocr_completed_count"),
            func.sum(
                case(
                    (
                        Document.digitization_status.in_(
                            [DigitizationStatus.VERIFIED, DigitizationStatus.ARCHIVED]
                        ),
                        1,
                    ),
                    else_=0,
                )
            ).label("verified_count"),
        )
        .join(Section, Document.section_id == Section.id)
        .where(Document.is_active.is_(True))
    )
    stmt, scope = _apply_reporting_scope(stmt, ctx)

    if ec_year is not None:
        stmt = stmt.where(Document.ec_year == ec_year)
    if section_id is not None:
        if scope == "section" and section_id not in ctx.section_ids:
            raise HTTPException(status_code=403, detail="Not authorized to report on this section.")
        stmt = stmt.where(Document.section_id == section_id)

    stmt = stmt.group_by(Document.ec_year, Section.id, Section.code, Section.name).order_by(
        Document.ec_year.asc(), Section.name.asc()
    )

    rows: list[DigitizationProgressRow] = []
    for yr, sid, scode, sname, total_id, scanned, uploaded, ocr_done, verified in db.execute(stmt).all():
        t = int(total_id or 0)
        v = int(verified or 0)
        pending_dig = max(0, t - v)
        pct = round((v / t) * 100.0, 1) if t else 0.0
        rows.append(
            DigitizationProgressRow(
                ec_year=yr,
                section_id=sid,
                section_code=scode,
                section_name=sname,
                total_identified=t,
                scanned_count=int(scanned or 0),
                uploaded_count=int(uploaded or 0),
                ocr_completed_count=int(ocr_done or 0),
                verified_count=v,
                pending_digitization_count=pending_dig,
                completion_pct=pct,
            )
        )
    return scope, rows


@router.get("/reports/digitization", response_model=DigitizationReportOut)
def get_digitization_report(
    ec_year: int | None = Query(default=None),
    section_id: uuid.UUID | None = Query(default=None),
    ctx: UserContext = Depends(require_permission("reports.org", "reports.section")),
    db: Session = Depends(get_db),
):
    """FR-12 digitization progress tracking report filterable by Ethiopian year and section."""
    scope, rows = _compute_digitization_rows(db, ctx, ec_year=ec_year, section_id=section_id)

    totals = None
    if rows:
        t_id = sum(r.total_identified for r in rows)
        t_ver = sum(r.verified_count for r in rows)
        totals = DigitizationProgressRow(
            ec_year=ec_year or 0,
            section_id=section_id or rows[0].section_id,
            section_code="ALL",
            section_name="All Filtered Sections",
            total_identified=t_id,
            scanned_count=sum(r.scanned_count for r in rows),
            uploaded_count=sum(r.uploaded_count for r in rows),
            ocr_completed_count=sum(r.ocr_completed_count for r in rows),
            verified_count=t_ver,
            pending_digitization_count=sum(r.pending_digitization_count for r in rows),
            completion_pct=round((t_ver / t_id) * 100.0, 1) if t_id else 0.0,
        )

    return DigitizationReportOut(scope=scope, totals=totals, rows=rows)


@router.get("/reports/digitization/export")
def export_digitization_csv(
    ec_year: int | None = Query(default=None),
    section_id: uuid.UUID | None = Query(default=None),
    ctx: UserContext = Depends(require_permission("reports.org", "reports.section")),
    db: Session = Depends(get_db),
):
    """Export digitization progress report as CSV for management review."""
    _, rows = _compute_digitization_rows(db, ctx, ec_year=ec_year, section_id=section_id)

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "Ethiopian Year",
            "Section Code",
            "Section Name",
            "Total Identified",
            "Scanned",
            "Uploaded",
            "OCR Completed",
            "Verified",
            "Pending Verification",
            "Completion %",
        ]
    )
    for r in rows:
        writer.writerow(
            [
                f"{r.ec_year} E.C.",
                r.section_code,
                r.section_name,
                r.total_identified,
                r.scanned_count,
                r.uploaded_count,
                r.ocr_completed_count,
                r.verified_count,
                r.pending_digitization_count,
                f"{r.completion_pct}%",
            ]
        )

    buf = io.BytesIO(output.getvalue().encode("utf-8-sig"))
    return StreamingResponse(
        buf,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="cdadms_digitization_report.csv"'},
    )


@router.get("/audit-logs", response_model=AuditLogListResponse)
def list_audit_logs(
    action: str | None = Query(default=None),
    entity_type: str | None = Query(default=None),
    user_id: uuid.UUID | None = Query(default=None),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=100),
    ctx: UserContext = Depends(require_permission("audit.view")),
    db: Session = Depends(get_db),
):
    """FR-10 immutable audit trail query for IT Admin and CEO."""
    stmt = select(AuditLog, User).outerjoin(User, AuditLog.user_id == User.id)

    if action and action.strip():
        stmt = stmt.where(AuditLog.action == action.strip())
    if entity_type and entity_type.strip():
        stmt = stmt.where(AuditLog.entity_type == entity_type.strip())
    if user_id is not None:
        stmt = stmt.where(AuditLog.user_id == user_id)
    if date_from is not None:
        stmt = stmt.where(AuditLog.created_at >= date_from)
    if date_to is not None:
        stmt = stmt.where(AuditLog.created_at <= date_to)

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(AuditLog.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items = [
        AuditLogItemOut(
            id=log.id,
            user_id=log.user_id,
            username=u.username if u else None,
            full_name=u.full_name if u else "System",
            action=log.action,
            entity_type=log.entity_type,
            entity_id=log.entity_id,
            document_id=log.document_id,
            details=log.details,
            ip_address=log.ip_address,
            created_at=log.created_at,
        )
        for log, u in rows
    ]

    return AuditLogListResponse(items=items, total=total, page=page, page_size=page_size)
