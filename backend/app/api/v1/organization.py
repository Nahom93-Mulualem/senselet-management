import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.auth import UserContext, require_permission
from app.db.models import Document, DocumentProject, DocumentType, EthiopianYear, Project, Section
from app.db.session import get_db
from app.schemas.organization import (
    DocumentTypeCreate,
    DocumentTypeOut,
    DocumentTypeUpdate,
    EthiopianYearCreate,
    EthiopianYearOut,
    ProjectCreate,
    ProjectOut,
    ProjectUpdate,
    SectionCreate,
    SectionOut,
    SectionUpdate,
)
from app.services.audit import record_audit

router = APIRouter(tags=["Organization & Reference Data"])


def _section_to_out(db: Session, section: Section) -> SectionOut:
    project_count = db.scalar(select(func.count(Project.id)).where(Project.section_id == section.id)) or 0
    doc_count = db.scalar(select(func.count(Document.id)).where(Document.section_id == section.id)) or 0
    return SectionOut(
        id=section.id,
        code=section.code,
        name=section.name,
        description=section.description,
        is_active=section.is_active,
        is_restricted_domain=section.is_restricted_domain,
        project_count=project_count,
        document_count=doc_count,
        created_at=section.created_at,
    )


def _project_document_count(db: Session, project_id: uuid.UUID) -> int:
    return (
        db.scalar(
            select(func.count(func.distinct(Document.id))).where(
                or_(
                    Document.primary_project_id == project_id,
                    Document.id.in_(
                        select(DocumentProject.document_id).where(DocumentProject.project_id == project_id)
                    ),
                )
            )
        )
        or 0
    )


def _project_to_out(db: Session, project: Project, section: Section) -> ProjectOut:
    return ProjectOut(
        id=project.id,
        section_id=project.section_id,
        section_name=section.name,
        section_code=section.code,
        code=project.code,
        name=project.name,
        reference_number=project.reference_number,
        status=project.status,
        description=project.description,
        document_count=_project_document_count(db, project.id),
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


@router.get("/sections", response_model=list[SectionOut])
def list_sections(
    active_only: bool = Query(default=False),
    ctx: UserContext = Depends(require_permission("sections.view", "sections.manage")),
    db: Session = Depends(get_db),
):
    stmt = select(Section).order_by(Section.name)
    if active_only:
        stmt = stmt.where(Section.is_active.is_(True))
    sections = db.scalars(stmt).all()
    return [_section_to_out(db, s) for s in sections]


@router.post("/sections", response_model=SectionOut, status_code=status.HTTP_201_CREATED)
def create_section(
    payload: SectionCreate,
    request: Request,
    ctx: UserContext = Depends(require_permission("sections.manage")),
    db: Session = Depends(get_db),
):
    code = payload.code.strip().upper()
    name = payload.name.strip()

    if db.scalar(select(Section).where((Section.code == code) | (func.lower(Section.name) == name.lower()))):
        raise HTTPException(status_code=409, detail="Section code or name already exists.")

    section = Section(
        code=code,
        name=name,
        description=payload.description,
        is_active=True,
        is_restricted_domain=payload.is_restricted_domain,
    )
    db.add(section)
    db.flush()

    record_audit(
        db,
        action="SECTION_CREATED",
        entity_type="section",
        user_id=ctx.user.id,
        entity_id=section.id,
        details={"code": section.code, "name": section.name},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(section)
    return _section_to_out(db, section)


@router.patch("/sections/{section_id}", response_model=SectionOut)
def update_section(
    section_id: uuid.UUID,
    payload: SectionUpdate,
    request: Request,
    ctx: UserContext = Depends(require_permission("sections.manage")),
    db: Session = Depends(get_db),
):
    section = db.scalar(select(Section).where(Section.id == section_id))
    if not section:
        raise HTTPException(status_code=404, detail="Section not found.")

    if payload.code is not None:
        new_code = payload.code.strip().upper()
        code_clash = db.scalar(
            select(Section).where(Section.code == new_code, Section.id != section.id)
        )
        if code_clash:
            raise HTTPException(status_code=409, detail="Another section already uses this code.")
        section.code = new_code

    if payload.name is not None:
        new_name = payload.name.strip()
        clash = db.scalar(
            select(Section).where(func.lower(Section.name) == new_name.lower(), Section.id != section.id)
        )
        if clash:
            raise HTTPException(status_code=409, detail="Another section already uses this name.")
        section.name = new_name

    if payload.description is not None:
        section.description = payload.description
    if payload.is_active is not None:
        section.is_active = payload.is_active
    if payload.is_restricted_domain is not None:
        section.is_restricted_domain = payload.is_restricted_domain

    record_audit(
        db,
        action="SECTION_UPDATED",
        entity_type="section",
        user_id=ctx.user.id,
        entity_id=section.id,
        details={"code": section.code, "name": section.name, "is_active": section.is_active},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(section)
    return _section_to_out(db, section)


@router.delete("/sections/{section_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_section(
    section_id: uuid.UUID,
    request: Request,
    ctx: UserContext = Depends(require_permission("sections.manage")),
    db: Session = Depends(get_db),
):
    """Prevent deletion of sections containing historical records or projects (FR-02)."""
    section = db.scalar(select(Section).where(Section.id == section_id))
    if not section:
        raise HTTPException(status_code=404, detail="Section not found.")

    doc_count = db.scalar(select(func.count(Document.id)).where(Document.section_id == section.id)) or 0
    project_count = db.scalar(select(func.count(Project.id)).where(Project.section_id == section.id)) or 0
    if doc_count > 0 or project_count > 0:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Cannot delete section '{section.name}' because it contains "
                f"{doc_count} document(s) and {project_count} project(s). "
                "Deactivate it or reassign records first."
            ),
        )

    record_audit(
        db,
        action="SECTION_DELETED",
        entity_type="section",
        user_id=ctx.user.id,
        entity_id=section.id,
        details={"code": section.code, "name": section.name},
        ip_address=request.client.host if request.client else None,
    )
    db.delete(section)
    db.commit()


@router.get("/projects", response_model=list[ProjectOut])
def list_projects(
    section_id: uuid.UUID | None = Query(default=None),
    ctx: UserContext = Depends(require_permission("projects.view", "projects.manage")),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Project, Section)
        .join(Section, Project.section_id == Section.id)
        .order_by(Section.name, Project.name)
    )
    if section_id:
        stmt = stmt.where(Project.section_id == section_id)

    # Enforce section boundary for users who do not hold org-wide view or manage permissions
    if not ctx.has_any_permission("documents.view_all", "sections.manage", "reports.org"):
        if not ctx.section_ids:
            return []
        stmt = stmt.where(Project.section_id.in_(ctx.section_ids))

    rows = db.execute(stmt).all()
    return [_project_to_out(db, proj, sec) for proj, sec in rows]


@router.post("/projects", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate,
    request: Request,
    ctx: UserContext = Depends(require_permission("projects.manage")),
    db: Session = Depends(get_db),
):
    section = db.scalar(select(Section).where(Section.id == payload.section_id))
    if not section:
        raise HTTPException(status_code=404, detail="Section not found.")

    if not ctx.has_any_permission("documents.view_all", "sections.manage") and not ctx.can_access_section(section.id):
        raise HTTPException(status_code=403, detail="Cannot create project in an unassigned section.")

    code = payload.code.strip().upper()
    if db.scalar(select(Project).where(Project.code == code)):
        raise HTTPException(status_code=409, detail=f"Project code '{code}' already exists.")

    name = payload.name.strip()
    if db.scalar(
        select(Project).where(
            Project.section_id == section.id,
            func.lower(Project.name) == name.lower(),
        )
    ):
        raise HTTPException(status_code=409, detail="Project name already exists in this section.")

    ref = payload.reference_number.strip() if payload.reference_number else None
    if ref and db.scalar(select(Project).where(Project.reference_number == ref)):
        raise HTTPException(status_code=409, detail="Project reference number already exists.")

    project = Project(
        section_id=section.id,
        code=code,
        name=name,
        reference_number=ref,
        status=payload.status,
        description=payload.description,
        created_by=ctx.user.id,
    )
    db.add(project)
    db.flush()

    record_audit(
        db,
        action="PROJECT_CREATED",
        entity_type="project",
        user_id=ctx.user.id,
        entity_id=project.id,
        details={"code": project.code, "name": project.name, "section": section.code, "reference_number": ref},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(project)
    return _project_to_out(db, project, section)


@router.patch("/projects/{project_id}", response_model=ProjectOut)
def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdate,
    request: Request,
    ctx: UserContext = Depends(require_permission("projects.manage")),
    db: Session = Depends(get_db),
):
    project = db.scalar(select(Project).where(Project.id == project_id))
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")

    if not ctx.has_any_permission("documents.view_all", "sections.manage") and not ctx.can_access_section(project.section_id):
        raise HTTPException(status_code=403, detail="Cannot modify project in an unassigned section.")

    doc_count = _project_document_count(db, project.id)
    old_values = {
        "code": project.code,
        "name": project.name,
        "reference_number": project.reference_number,
        "section_id": str(project.section_id),
        "status": project.status.value,
    }

    if payload.section_id is not None and payload.section_id != project.section_id:
        if doc_count > 0:
            raise HTTPException(
                status_code=409,
                detail="Cannot change project section while documents are linked to this project.",
            )
        target_sec = db.scalar(select(Section).where(Section.id == payload.section_id))
        if not target_sec:
            raise HTTPException(status_code=404, detail="Target section not found.")
        if not ctx.has_any_permission("documents.view_all", "sections.manage") and not ctx.can_access_section(target_sec.id):
            raise HTTPException(status_code=403, detail="Cannot move project to an unassigned section.")
        project.section_id = target_sec.id

    if payload.code is not None:
        new_code = payload.code.strip().upper()
        if new_code != project.code:
            if doc_count > 0:
                raise HTTPException(
                    status_code=409,
                    detail="Project code cannot be edited once documents are linked to this project.",
                )
            if db.scalar(select(Project).where(Project.code == new_code, Project.id != project.id)):
                raise HTTPException(status_code=409, detail=f"Project code '{new_code}' already exists.")
            project.code = new_code

    if payload.name is not None:
        project.name = payload.name.strip()

    clash_name = db.scalar(
        select(Project).where(
            Project.section_id == project.section_id,
            func.lower(Project.name) == project.name.lower(),
            Project.id != project.id,
        )
    )
    if clash_name:
        raise HTTPException(status_code=409, detail="Project name already exists in this section.")

    if payload.reference_number is not None:
        ref = payload.reference_number.strip() or None
        if ref:
            clash = db.scalar(select(Project).where(Project.reference_number == ref, Project.id != project.id))
            if clash:
                raise HTTPException(status_code=409, detail="Reference number already exists.")
        project.reference_number = ref

    if payload.status is not None:
        project.status = payload.status
    if payload.description is not None:
        project.description = payload.description

    section = db.scalar(select(Section).where(Section.id == project.section_id))
    record_audit(
        db,
        action="PROJECT_UPDATED",
        entity_type="project",
        user_id=ctx.user.id,
        entity_id=project.id,
        details={
            "before": old_values,
            "after": {
                "code": project.code,
                "name": project.name,
                "reference_number": project.reference_number,
                "section_id": str(project.section_id),
                "section_code": section.code if section else None,
                "status": project.status.value,
            },
        },
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(project)
    return _project_to_out(db, project, section)


@router.get("/ethiopian-years", response_model=list[EthiopianYearOut])
def list_ethiopian_years(
    ctx: UserContext = Depends(require_permission("sections.view", "years.manage", "documents.upload")),
    db: Session = Depends(get_db),
):
    years = db.scalars(select(EthiopianYear).order_by(EthiopianYear.year_ec)).all()
    return [
        EthiopianYearOut(id=y.id, year_ec=y.year_ec, label=y.label, is_active=y.is_active)
        for y in years
    ]


@router.post("/ethiopian-years", response_model=EthiopianYearOut, status_code=status.HTTP_201_CREATED)
def add_ethiopian_year(
    payload: EthiopianYearCreate,
    request: Request,
    ctx: UserContext = Depends(require_permission("years.manage")),
    db: Session = Depends(get_db),
):
    if db.scalar(select(EthiopianYear).where(EthiopianYear.year_ec == payload.year_ec)):
        raise HTTPException(status_code=409, detail=f"{payload.year_ec} E.C. already exists.")

    label = (payload.label or f"{payload.year_ec} E.C.").strip()
    year = EthiopianYear(year_ec=payload.year_ec, label=label, is_active=True)
    db.add(year)
    db.flush()

    record_audit(
        db,
        action="ETHIOPIAN_YEAR_ADDED",
        entity_type="ethiopian_year",
        user_id=ctx.user.id,
        entity_id=year.id,
        details={"year_ec": year.year_ec, "label": year.label},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return EthiopianYearOut(id=year.id, year_ec=year.year_ec, label=year.label, is_active=year.is_active)


@router.get("/document-types", response_model=list[DocumentTypeOut])
def list_document_types(
    active_only: bool = Query(default=False),
    ctx: UserContext = Depends(require_permission("sections.view", "document_types.manage", "documents.upload")),
    db: Session = Depends(get_db),
):
    stmt = select(DocumentType).order_by(DocumentType.name)
    if active_only:
        stmt = stmt.where(DocumentType.is_active.is_(True))
    types = db.scalars(stmt).all()
    return [
        DocumentTypeOut(
            id=dt.id, code=dt.code, name=dt.name, description=dt.description, is_active=dt.is_active
        )
        for dt in types
    ]


@router.post("/document-types", response_model=DocumentTypeOut, status_code=status.HTTP_201_CREATED)
def create_document_type(
    payload: DocumentTypeCreate,
    request: Request,
    ctx: UserContext = Depends(require_permission("document_types.manage")),
    db: Session = Depends(get_db),
):
    code = payload.code.strip().upper()
    name = payload.name.strip()
    if db.scalar(select(DocumentType).where((DocumentType.code == code) | (func.lower(DocumentType.name) == name.lower()))):
        raise HTTPException(status_code=409, detail="Document type code or name already exists.")

    dt = DocumentType(code=code, name=name, description=payload.description, is_active=True)
    db.add(dt)
    db.flush()

    record_audit(
        db,
        action="DOCUMENT_TYPE_CREATED",
        entity_type="document_type",
        user_id=ctx.user.id,
        entity_id=dt.id,
        details={"code": dt.code, "name": dt.name},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return DocumentTypeOut(id=dt.id, code=dt.code, name=dt.name, description=dt.description, is_active=dt.is_active)


@router.patch("/document-types/{type_id}", response_model=DocumentTypeOut)
def update_document_type(
    type_id: uuid.UUID,
    payload: DocumentTypeUpdate,
    request: Request,
    ctx: UserContext = Depends(require_permission("document_types.manage")),
    db: Session = Depends(get_db),
):
    dt = db.scalar(select(DocumentType).where(DocumentType.id == type_id))
    if not dt:
        raise HTTPException(status_code=404, detail="Document type not found.")

    if payload.name is not None:
        dt.name = payload.name.strip()
    if payload.description is not None:
        dt.description = payload.description
    if payload.is_active is not None:
        dt.is_active = payload.is_active

    record_audit(
        db,
        action="DOCUMENT_TYPE_UPDATED",
        entity_type="document_type",
        user_id=ctx.user.id,
        entity_id=dt.id,
        details={"name": dt.name, "is_active": dt.is_active},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return DocumentTypeOut(id=dt.id, code=dt.code, name=dt.name, description=dt.description, is_active=dt.is_active)
