"""Idempotent database seeder for CDADMS reference data, RBAC matrix, and initial IT Admin."""

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.models import (
    DocumentType,
    EthiopianYear,
    Permission,
    Role,
    RolePermission,
    Section,
    User,
    UserRole,
)
from app.db.session import SessionLocal


INITIAL_SECTIONS = [
    ("ENG", "Engineering", "Engineering designs, drawings, BOQs, and technical site records.", False),
    ("CBP", "Crusher and Batching Plant", "Crusher operations, batching logs, production, and maintenance.", False),
    ("STO", "Store", "Inventory, store issue/receipt vouchers, and asset custody records.", False),
    ("PUR", "Purchase", "Procurement, supplier quotations, purchase orders, and requisitions.", False),
    ("FIN", "Finance", "Financial ledgers, receipts, invoices, and accounting records.", True),
    ("HR", "HR", "Human resources, personnel files, contracts, and payroll records.", True),
    ("TRL", "Transport and Logistics", "Fleet management, dispatch, fuel logs, and logistics records.", False),
]

INITIAL_DOCUMENT_TYPES = [
    ("STR_DRW", "Structural drawings"),
    ("ARC_DRW", "Architectural drawings"),
    ("BOQ", "Bills of Quantities (BOQ)"),
    ("CONTRACT", "Contracts"),
    ("FIN_LEDGER", "Financial ledgers"),
    ("RECEIPT", "Receipts"),
    ("INVOICE", "Invoices"),
    ("ASSET_REG", "Asset registers"),
    ("HR_REC", "HR records"),
    ("PO", "Purchase orders"),
    ("STORE_REC", "Store records"),
    ("REPORT", "Reports"),
    ("OTHER", "Other"),
]

PERMISSIONS_CATALOG = [
    ("users.manage", "Manage Users", "Create, activate, deactivate users and assign roles", "administration"),
    ("roles.manage", "Manage Roles & Permissions", "Create roles and configure role permissions", "administration"),
    ("sections.view", "View Sections", "View organizational sections", "organization"),
    ("sections.manage", "Manage Sections", "Create, rename, and deactivate organizational sections", "organization"),
    ("projects.view", "View Projects", "View projects across accessible sections", "organization"),
    ("projects.manage", "Manage Projects", "Create and update projects and completion status", "organization"),
    ("document_types.manage", "Manage Document Types", "Add and manage dynamic document classification types", "organization"),
    ("years.manage", "Manage Ethiopian Years", "Add and manage Ethiopian calendar archive years", "organization"),
    ("documents.view_all", "View All Sections Documents", "Access authorized documents across all organizational sections", "documents"),
    ("documents.view_section", "View Assigned Section Documents", "Access permitted documents within assigned sections", "documents"),
    ("documents.upload", "Upload Documents", "Upload scanned files and register document metadata", "documents"),
    ("documents.edit_metadata", "Edit Document Metadata", "Modify document classification and metadata", "documents"),
    ("documents.download", "Download Documents", "Download original permitted documents", "documents"),
    ("documents.flag_mistaken", "Flag Mistaken Uploads", "Flag mistakenly uploaded documents with a reason for review", "documents"),
    ("documents.deactivate", "Deactivate Documents", "Controlled soft-deactivation and restoration of documents", "documents"),
    ("documents.view_restricted", "View Restricted Documents", "Access Restricted confidentiality documents", "confidentiality"),
    ("documents.view_confidential", "View Highly Confidential Documents", "Access Highly Confidential documents", "confidentiality"),
    ("confidential.hr_finance", "Access Sensitive HR & Finance", "Access restricted HR and Financial records", "confidentiality"),
    ("ocr.run", "Run OCR", "Trigger or re-run OCR processing", "ocr"),
    ("ocr.verify", "Verify & Correct OCR", "Review and correct extracted OCR text", "ocr"),
    ("reports.org", "View Organization Reports", "Access executive organization-wide dashboards and reports", "reporting"),
    ("reports.section", "View Section Reports", "Access section-level dashboards and digitization reports", "reporting"),
    ("audit.view", "View Audit Logs", "Inspect system and document audit trail", "security"),
    ("backups.manage", "Manage Backups & Recovery", "Execute, verify, and restore system backups", "administration"),
    ("system.configure", "Configure System & OCR", "Manage OCR thresholds and system settings", "administration"),
]

# SRS Section 3.1 & 3.6: IT Admin has technical admin duties separated from confidential content access.
ROLE_DEFINITIONS: dict[str, tuple[str, list[str]]] = {
    "IT Admin": (
        "Super Administrator / IT Administrator with technical configuration, user, section, backup, and audit control.",
        [
            "users.manage",
            "roles.manage",
            "sections.view",
            "sections.manage",
            "projects.view",
            "projects.manage",
            "document_types.manage",
            "years.manage",
            "reports.org",
            "audit.view",
            "backups.manage",
            "system.configure",
        ],
    ),
    "CEO": (
        "CEO / Executive with organization-wide document access, dashboards, and reports.",
        [
            "sections.view",
            "projects.view",
            "projects.manage",
            "documents.view_all",
            "documents.view_section",
            "documents.upload",
            "documents.edit_metadata",
            "documents.download",
            "documents.view_restricted",
            "documents.view_confidential",
            "confidential.hr_finance",
            "ocr.run",
            "ocr.verify",
            "reports.org",
            "reports.section",
            "audit.view",
        ],
    ),
    "Section Manager": (
        "Department / Section Manager managing documents, OCR verification, and reports within assigned sections.",
        [
            "sections.view",
            "projects.view",
            "projects.manage",
            "documents.view_section",
            "documents.upload",
            "documents.edit_metadata",
            "documents.download",
            "documents.flag_mistaken",
            "documents.deactivate",
            "documents.view_restricted",
            "ocr.run",
            "ocr.verify",
            "reports.section",
        ],
    ),
    "Section Employee": (
        "Section Employee with view, search, and permitted download access in assigned sections.",
        [
            "sections.view",
            "projects.view",
            "documents.view_section",
            "documents.download",
        ],
    ),
    "Records Officer": (
        "Records / Digitization Officer registering physical archives, uploading scans, and reviewing OCR.",
        [
            "sections.view",
            "projects.view",
            "projects.manage",
            "documents.view_section",
            "documents.upload",
            "documents.edit_metadata",
            "documents.flag_mistaken",
            "ocr.run",
            "ocr.verify",
            "reports.section",
        ],
    ),
}


def seed_database(db: Session) -> None:
    """Seed initial sections, Ethiopian years 2001-2019 E.C., document types, RBAC, and default admin."""
    # 1. Permissions
    perm_by_code: dict[str, Permission] = {}
    for code, name, desc, category in PERMISSIONS_CATALOG:
        perm = db.scalar(select(Permission).where(Permission.code == code))
        if not perm:
            perm = Permission(code=code, name=name, description=desc, category=category)
            db.add(perm)
            db.flush()
        perm_by_code[code] = perm

    # 2. Roles & RolePermissions
    role_by_name: dict[str, Role] = {}
    for role_name, (desc, perm_codes) in ROLE_DEFINITIONS.items():
        role = db.scalar(select(Role).where(Role.name == role_name))
        if not role:
            role = Role(name=role_name, description=desc, is_system_role=True)
            db.add(role)
            db.flush()
        role_by_name[role_name] = role

        existing_perm_ids = set(
            db.scalars(select(RolePermission.permission_id).where(RolePermission.role_id == role.id)).all()
        )
        for p_code in perm_codes:
            perm = perm_by_code[p_code]
            if perm.id not in existing_perm_ids:
                db.add(RolePermission(role_id=role.id, permission_id=perm.id))

    # 3. Sections
    for code, name, desc, is_restricted in INITIAL_SECTIONS:
        existing_sec = db.scalar(
            select(Section).where(
                or_(Section.code == code, func.lower(Section.name) == name.lower())
            )
        )
        if not existing_sec:
            db.add(
                Section(
                    code=code,
                    name=name,
                    description=desc,
                    is_active=True,
                    is_restricted_domain=is_restricted,
                )
            )

    # 4. Ethiopian Years (2001 - 2019 E.C.)
    for year in range(2001, 2020):
        if not db.scalar(select(EthiopianYear).where(EthiopianYear.year_ec == year)):
            db.add(EthiopianYear(year_ec=year, label=f"{year} E.C.", is_active=True))

    # 5. Document Types
    for code, name in INITIAL_DOCUMENT_TYPES:
        if not db.scalar(select(DocumentType).where(DocumentType.code == code)):
            db.add(DocumentType(code=code, name=name, is_active=True))

    # 6. Initial IT Administrator Account (must change password on first login)
    admin_user = db.scalar(select(User).where(User.username == "admin"))
    if not admin_user:
        admin_user = User(
            username="admin",
            email="admin@cdadms.local",
            full_name="System IT Administrator",
            password_hash=hash_password("Admin@2019EC"),
            is_active=True,
            must_change_password=False,
        )
        db.add(admin_user)
        db.flush()
        db.add(UserRole(user_id=admin_user.id, role_id=role_by_name["IT Admin"].id))

    db.commit()


if __name__ == "__main__":
    with SessionLocal() as session:
        seed_database(session)
    print("CDADMS database seeded successfully.")
