import io
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.models import Document, ProjectStatus, Role, Section, User, UserRole, UserSection
from app.services.storage import build_canonical_name, detect_valid_mime


def test_canonical_naming_and_magic_bytes():
    name = build_canonical_name(
        ec_year=2001,
        section_code="ENG",
        project_code="Project A",
        document_type_code="BOQ",
        reference_number="001",
        fallback_seq="0001",
    )
    assert name == "2001EC_ENG_PROJECTA_BOQ_001"
    assert detect_valid_mime(b"%PDF-1.7\n...", ".pdf") == "application/pdf"
    assert detect_valid_mime(b"\x89PNG\r\n\x1a\n...", ".png") == "image/png"


def test_upload_viewer_and_it_admin_confidentiality_boundary(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch,
):
    from app.core.config import get_settings

    settings = get_settings()
    monkeypatch.setattr(settings, "STORAGE_ROOT", tmp_path)

    hr_section = db_session.scalar(select(Section).where(Section.code == "HR"))
    eng_section = db_session.scalar(select(Section).where(Section.code == "ENG"))
    ceo_role = db_session.scalar(select(Role).where(Role.name == "CEO"))
    assert hr_section is not None and eng_section is not None and ceo_role is not None

    ceo_user = User(
        username="ceo_test",
        full_name="CEO User",
        password_hash=hash_password("CeoPass2019"),
        is_active=True,
        must_change_password=False,
    )
    db_session.add(ceo_user)
    db_session.flush()
    db_session.add(UserRole(user_id=ceo_user.id, role_id=ceo_role.id))
    db_session.commit()

    # Login as CEO and upload a Highly Confidential HR document
    assert client.post("/api/v1/auth/login", json={"username": "ceo_test", "password": "CeoPass2019"}).status_code == 200

    years = client.get("/api/v1/ethiopian-years").json()
    doc_types = client.get("/api/v1/document-types").json()

    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"
    upload_resp = client.post(
        "/api/v1/documents",
        data={
            "title": "Executive HR Contract 2005",
            "ethiopian_year_id": years[4]["id"],
            "section_id": str(hr_section.id),
            "document_type_id": doc_types[0]["id"],
            "confidentiality_level": "Highly Confidential",
            "reference_number": "HR-009",
        },
        files=[("files", ("contract.pdf", io.BytesIO(pdf_bytes), "application/pdf"))],
    )
    assert upload_resp.status_code == 201
    doc_id = upload_resp.json()["id"]

    # Switch to IT Admin: must NOT see or access Highly Confidential HR document
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/auth/login", json={"username": "admin", "password": "Admin@2019EC"}).status_code == 200

    # Clear forced password change for test or test directly via detail endpoint
    list_resp = client.get("/api/v1/documents")
    assert list_resp.status_code == 200
    assert all(item["id"] != doc_id for item in list_resp.json()["items"])

    detail_resp = client.get(f"/api/v1/documents/{doc_id}")
    assert detail_resp.status_code == 403

    doc_row = db_session.scalar(select(Document).where(Document.id == doc_id))
    assert doc_row is not None


def test_strict_section_project_boundary_and_canonical_edit(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch,
):
    from app.core.config import get_settings
    from app.db.models import Project

    settings = get_settings()
    monkeypatch.setattr(settings, "STORAGE_ROOT", tmp_path)

    eng_section = db_session.scalar(select(Section).where(Section.code == "ENG"))
    crusher_section = db_session.scalar(select(Section).where(Section.code == "CBP"))
    ceo_role = db_session.scalar(select(Role).where(Role.name == "CEO"))
    assert eng_section is not None and crusher_section is not None and ceo_role is not None

    adeday = Project(
        section_id=eng_section.id,
        code="ADE",
        name="Adeday",
        reference_number="ADEDAY",
        status=ProjectStatus.ACTIVE,
    )
    db_session.add(adeday)

    ceo_user = db_session.scalar(select(User).where(User.username == "ceo_proj_test"))
    if not ceo_user:
        ceo_user = User(
            username="ceo_proj_test",
            full_name="CEO Project Tester",
            password_hash=hash_password("CeoPass2019"),
            is_active=True,
            must_change_password=False,
        )
        db_session.add(ceo_user)
        db_session.flush()
        db_session.add(UserRole(user_id=ceo_user.id, role_id=ceo_role.id))
    db_session.commit()

    assert client.post("/api/v1/auth/login", json={"username": "ceo_proj_test", "password": "CeoPass2019"}).status_code == 200

    years = client.get("/api/v1/ethiopian-years").json()
    doc_types = client.get("/api/v1/document-types").json()
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"

    # Attempting to link an Engineering project (Adeday) under Crusher & Batching Plant must fail with 400
    bad_resp = client.post(
        "/api/v1/documents",
        data={
            "title": "Cross Section Invalid Link",
            "ethiopian_year_id": years[0]["id"],
            "section_id": str(crusher_section.id),
            "document_type_id": doc_types[0]["id"],
            "primary_project_id": str(adeday.id),
            "confidentiality_level": "Internal",
        },
        files=[("files", ("bad.pdf", io.BytesIO(pdf_bytes), "application/pdf"))],
    )
    assert bad_resp.status_code == 400
    assert "belongs to Engineering (ENG)" in bad_resp.json()["detail"]

    # Valid upload under Engineering with custom canonical_name and EC date conversion
    ok_resp = client.post(
        "/api/v1/documents",
        data={
            "title": "Adeday Structural Plan",
            "ethiopian_year_id": years[0]["id"],
            "section_id": str(eng_section.id),
            "document_type_id": doc_types[0]["id"],
            "primary_project_id": str(adeday.id),
            "ec_month": "1",
            "ec_day": "1",
            "canonical_name": "Adeday_Custom_Plan.pdf",
            "confidentiality_level": "Internal",
        },
        files=[("files", ("plan.pdf", io.BytesIO(pdf_bytes), "application/pdf"))],
    )
    assert ok_resp.status_code == 201
    payload = ok_resp.json()
    assert payload["canonical_name"] == "Adeday_Custom_Plan"
    assert payload["gregorian_date"] == "2008-09-11"

    # 409 lock: cannot edit project code or change section once a document is linked
    lock_code_resp = client.patch(
        f"/api/v1/projects/{adeday.id}",
        json={"code": "ADEDAY2"},
    )
    assert lock_code_resp.status_code == 409

    lock_sec_resp = client.patch(
        f"/api/v1/projects/{adeday.id}",
        json={"section_id": str(crusher_section.id)},
    )
    assert lock_sec_resp.status_code == 409


def test_mistaken_flag_deactivate_and_restore_governance(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch,
):
    from app.core.config import get_settings

    settings = get_settings()
    monkeypatch.setattr(settings, "STORAGE_ROOT", tmp_path)

    eng_section = db_session.scalar(select(Section).where(Section.code == "ENG"))
    rec_role = db_session.scalar(select(Role).where(Role.name == "Records Officer"))
    mgr_role = db_session.scalar(select(Role).where(Role.name == "Section Manager"))
    assert eng_section is not None and rec_role is not None and mgr_role is not None

    rec_user = User(
        username="rec_flag_test",
        full_name="Records Tester",
        password_hash=hash_password("RecPass2019"),
        is_active=True,
        must_change_password=False,
    )
    mgr_user = User(
        username="mgr_flag_test",
        full_name="Manager Tester",
        password_hash=hash_password("MgrPass2019"),
        is_active=True,
        must_change_password=False,
    )
    db_session.add_all([rec_user, mgr_user])
    db_session.flush()
    db_session.add_all([
        UserRole(user_id=rec_user.id, role_id=rec_role.id),
        UserSection(user_id=rec_user.id, section_id=eng_section.id, is_primary=True),
        UserRole(user_id=mgr_user.id, role_id=mgr_role.id),
        UserSection(user_id=mgr_user.id, section_id=eng_section.id, is_primary=True),
    ])
    db_session.commit()

    # Records Officer uploads and flags mistaken file, but CANNOT deactivate or restore
    assert client.post("/api/v1/auth/login", json={"username": "rec_flag_test", "password": "RecPass2019"}).status_code == 200
    years = client.get("/api/v1/ethiopian-years").json()
    doc_types = client.get("/api/v1/document-types").json()
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"

    up_resp = client.post(
        "/api/v1/documents",
        data={
            "title": "Wrong Scan Uploaded",
            "ethiopian_year_id": years[0]["id"],
            "section_id": str(eng_section.id),
            "document_type_id": doc_types[0]["id"],
            "confidentiality_level": "Internal",
        },
        files=[("files", ("wrong.pdf", io.BytesIO(pdf_bytes), "application/pdf"))],
    )
    assert up_resp.status_code == 201
    doc_id = up_resp.json()["id"]

    flag_resp = client.post(
        f"/api/v1/documents/{doc_id}/flag-mistaken",
        json={"reason": "Wrong scan attached to Engineering"},
    )
    assert flag_resp.status_code == 200
    assert flag_resp.json()["is_flagged_mistaken"] is True
    assert client.post(f"/api/v1/documents/{doc_id}/deactivate").status_code == 403
    assert client.get("/api/v1/documents?record_state=deactivated").status_code == 403

    # Section Manager sees flagged record, deactivates it, views deactivated queue, and restores it
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/auth/login", json={"username": "mgr_flag_test", "password": "MgrPass2019"}).status_code == 200

    flagged_list = client.get("/api/v1/documents?record_state=flagged").json()["items"]
    assert any(item["id"] == doc_id for item in flagged_list)

    deact_resp = client.post(
        f"/api/v1/documents/{doc_id}/deactivate",
        json={"reason": "Confirmed wrong file"},
    )
    assert deact_resp.status_code == 200
    assert deact_resp.json()["is_active"] is False

    deact_list = client.get("/api/v1/documents?record_state=deactivated").json()["items"]
    assert any(item["id"] == doc_id for item in deact_list)

    rest_resp = client.post(f"/api/v1/documents/{doc_id}/restore")
    assert rest_resp.status_code == 200
    assert rest_resp.json()["is_active"] is True
    assert rest_resp.json()["is_flagged_mistaken"] is False
