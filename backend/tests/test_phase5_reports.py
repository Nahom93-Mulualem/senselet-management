import io
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.models import Role, Section, User, UserRole, UserSection


def test_dashboards_digitization_reports_and_audit_logs(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch,
):
    from app.core.config import get_settings

    settings = get_settings()
    monkeypatch.setattr(settings, "STORAGE_ROOT", tmp_path)

    eng_sec = db_session.scalar(select(Section).where(Section.code == "ENG"))
    str_sec = db_session.scalar(select(Section).where(Section.code == "STO"))
    ceo_role = db_session.scalar(select(Role).where(Role.name == "CEO"))
    mgr_role = db_session.scalar(select(Role).where(Role.name == "Section Manager"))
    assert eng_sec and str_sec and ceo_role and mgr_role

    ceo = User(
        username="ceo_rep",
        full_name="CEO Executive",
        password_hash=hash_password("CeoPass2019"),
        is_active=True,
        must_change_password=False,
    )
    eng_mgr = User(
        username="eng_mgr",
        full_name="Engineering Manager",
        password_hash=hash_password("MgrPass2019"),
        is_active=True,
        must_change_password=False,
    )
    db_session.add_all([ceo, eng_mgr])
    db_session.flush()
    db_session.add(UserRole(user_id=ceo.id, role_id=ceo_role.id))
    db_session.add(UserRole(user_id=eng_mgr.id, role_id=mgr_role.id))
    db_session.add(UserSection(user_id=eng_mgr.id, section_id=eng_sec.id, is_primary=True))
    db_session.commit()

    assert client.post("/api/v1/auth/login", json={"username": "ceo_rep", "password": "CeoPass2019"}).status_code == 200
    years = client.get("/api/v1/ethiopian-years").json()
    doc_types = client.get("/api/v1/document-types").json()
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"

    # Register 1 physical Identified document in Store
    phys = client.post(
        "/api/v1/documents/register-physical",
        json={
            "title": "Store Archive Box 2001",
            "ethiopian_year_id": years[0]["id"],
            "section_id": str(str_sec.id),
            "document_type_id": doc_types[0]["id"],
            "digitization_status": "Identified",
        },
    )
    assert phys.status_code == 201

    # Upload 1 document in Engineering
    assert (
        client.post(
            "/api/v1/documents",
            data={
                "title": "Engineering Spec 2001",
                "ethiopian_year_id": years[0]["id"],
                "section_id": str(eng_sec.id),
                "document_type_id": doc_types[0]["id"],
            },
            files=[("files", ("spec.pdf", io.BytesIO(pdf_bytes), "application/pdf"))],
        ).status_code
        == 201
    )

    ceo_dash = client.get("/api/v1/dashboard").json()
    assert ceo_dash["scope"] == "organization"
    assert ceo_dash["total_registered_documents"] == 2

    csv_resp = client.get("/api/v1/reports/digitization/export")
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers["content-type"]

    audit_resp = client.get("/api/v1/audit-logs")
    assert audit_resp.status_code == 200
    assert audit_resp.json()["total"] >= 2

    # Switch to Engineering Manager: sees section-scoped dashboard and cannot view audit logs
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/auth/login", json={"username": "eng_mgr", "password": "MgrPass2019"}).status_code == 200

    mgr_dash = client.get("/api/v1/dashboard").json()
    assert mgr_dash["scope"] == "section"
    assert mgr_dash["total_registered_documents"] == 1
    assert client.get("/api/v1/audit-logs").status_code == 403
