import uuid
from dataclasses import dataclass

from sqlalchemy import Select, and_, exists, false, or_, select
from sqlalchemy.orm import Session

from app.core.auth import UserContext
from app.db.models import (
    ConfidentialityLevel,
    Document,
    DocumentAccessPermission,
    Role,
    Section,
    UserRole,
)


@dataclass(frozen=True)
class DocumentCapabilities:
    can_view: bool
    can_download: bool
    can_edit_metadata: bool
    can_verify_ocr: bool
    can_flag_mistaken: bool
    can_deactivate: bool


def _user_role_ids(db: Session, user_id: uuid.UUID) -> list[uuid.UUID]:
    return list(
        db.scalars(
            select(Role.id)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(UserRole.user_id == user_id)
        ).all()
    )


def evaluate_document_access(
    db: Session,
    ctx: UserContext,
    document: Document,
    section: Section,
) -> DocumentCapabilities:
    """Compute effective permissions for a single document respecting RBAC, section, confidentiality, and explicit grants."""
    role_ids = _user_role_ids(db, ctx.user.id)

    grant_filters = [DocumentAccessPermission.user_id == ctx.user.id]
    if role_ids:
        grant_filters.append(DocumentAccessPermission.role_id.in_(role_ids))

    grants = db.scalars(
        select(DocumentAccessPermission).where(
            or_(
                DocumentAccessPermission.document_id == document.id,
                and_(
                    DocumentAccessPermission.document_id.is_(None),
                    DocumentAccessPermission.section_id == document.section_id,
                ),
            ),
            or_(*grant_filters),
        )
    ).all()

    explicit_view = any(g.can_view for g in grants)
    explicit_download = any(g.can_download for g in grants)
    explicit_edit = any(g.can_edit_metadata for g in grants)
    explicit_verify = any(g.can_verify_ocr for g in grants)

    # Role-based section check
    in_scope = ctx.has_permission("documents.view_all") or (
        ctx.has_permission("documents.view_section") and document.section_id in ctx.section_ids
    )

    # Confidentiality check
    conf_ok = False
    if document.confidentiality_level in (ConfidentialityLevel.PUBLIC, ConfidentialityLevel.INTERNAL):
        conf_ok = True
    elif document.confidentiality_level == ConfidentialityLevel.RESTRICTED:
        conf_ok = ctx.has_any_permission("documents.view_restricted", "documents.view_confidential")
    elif document.confidentiality_level == ConfidentialityLevel.HIGHLY_CONFIDENTIAL:
        conf_ok = ctx.has_permission("documents.view_confidential")

    # Extra restriction for HR / Finance sensitive records (SRS 3.6)
    hr_fin_ok = True
    if section.is_restricted_domain and document.confidentiality_level in (
        ConfidentialityLevel.RESTRICTED,
        ConfidentialityLevel.HIGHLY_CONFIDENTIAL,
    ):
        hr_fin_ok = ctx.has_permission("confidential.hr_finance")

    can_view = explicit_view or (in_scope and conf_ok and hr_fin_ok)
    if not can_view:
        return DocumentCapabilities(
            can_view=False,
            can_download=False,
            can_edit_metadata=False,
            can_verify_ocr=False,
            can_flag_mistaken=False,
            can_deactivate=False,
        )

    return DocumentCapabilities(
        can_view=True,
        can_download=explicit_download or ctx.has_permission("documents.download"),
        can_edit_metadata=explicit_edit or ctx.has_permission("documents.edit_metadata"),
        can_verify_ocr=explicit_verify or ctx.has_permission("ocr.verify"),
        can_flag_mistaken=ctx.has_permission("documents.flag_mistaken"),
        can_deactivate=ctx.has_permission("documents.deactivate"),
    )


def apply_document_access_filter(
    stmt: Select,
    ctx: UserContext,
    db: Session,
) -> Select:
    """Apply SQL-level RBAC, section, confidentiality, and explicit grant filtering to Document queries."""
    role_ids = _user_role_ids(db, ctx.user.id)

    grant_subject = [DocumentAccessPermission.user_id == ctx.user.id]
    if role_ids:
        grant_subject.append(DocumentAccessPermission.role_id.in_(role_ids))

    explicit_grant_exists = exists(
        select(DocumentAccessPermission.id).where(
            DocumentAccessPermission.can_view.is_(True),
            or_(
                DocumentAccessPermission.document_id == Document.id,
                and_(
                    DocumentAccessPermission.document_id.is_(None),
                    DocumentAccessPermission.section_id == Document.section_id,
                ),
            ),
            or_(*grant_subject),
        )
    )

    # Allowed confidentiality levels via role permissions
    allowed_levels: list[ConfidentialityLevel] = []
    if ctx.has_any_permission("documents.view_all", "documents.view_section"):
        allowed_levels.extend([ConfidentialityLevel.PUBLIC, ConfidentialityLevel.INTERNAL])
        if ctx.has_any_permission("documents.view_restricted", "documents.view_confidential"):
            allowed_levels.append(ConfidentialityLevel.RESTRICTED)
        if ctx.has_permission("documents.view_confidential"):
            allowed_levels.append(ConfidentialityLevel.HIGHLY_CONFIDENTIAL)

    if not allowed_levels:
        return stmt.where(explicit_grant_exists)

    if ctx.has_permission("documents.view_all"):
        section_clause = True
    elif ctx.section_ids:
        section_clause = Document.section_id.in_(ctx.section_ids)
    else:
        section_clause = false()

    if ctx.has_permission("confidential.hr_finance"):
        hr_fin_clause = True
    else:
        hr_fin_clause = or_(
            Section.is_restricted_domain.is_(False),
            Document.confidentiality_level.in_(
                [ConfidentialityLevel.PUBLIC, ConfidentialityLevel.INTERNAL]
            ),
        )

    role_based_clause = and_(
        section_clause,
        Document.confidentiality_level.in_(allowed_levels),
        hr_fin_clause,
    )

    return stmt.where(or_(explicit_grant_exists, role_based_clause))
