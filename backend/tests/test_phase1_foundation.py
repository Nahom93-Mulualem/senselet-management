from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import (
    generate_session_token,
    hash_password,
    validate_password_strength,
    verify_password,
)
from app.db.models import DocumentType, EthiopianYear, Role, Section
from app.db.seed import ROLE_DEFINITIONS


def test_password_hashing_and_validation():
    hashed = hash_password("SecurePass2019")
    assert verify_password("SecurePass2019", hashed) is True
    assert verify_password("WrongPass", hashed) is False
    assert validate_password_strength("short1") is not None
    assert validate_password_strength("onlyletters") is not None
    assert validate_password_strength("12345678") is not None
    assert validate_password_strength("ValidPass1") is None


def test_session_token_digest_differs_from_raw():
    raw, digest = generate_session_token()
    assert raw != digest
    assert len(digest) == 64


def test_seeded_reference_data_and_it_admin_separation(db_session: Session):
    sections = db_session.scalars(select(Section)).all()
    assert len(sections) == 7
    years = db_session.scalars(select(EthiopianYear)).all()
    assert len(years) == 19
    assert min(y.year_ec for y in years) == 2001
    assert max(y.year_ec for y in years) == 2019

    doc_types = db_session.scalars(select(DocumentType)).all()
    assert len(doc_types) == 13

    it_admin_perms = set(ROLE_DEFINITIONS["IT Admin"][1])
    assert "users.manage" in it_admin_perms
    assert "sections.manage" in it_admin_perms
    assert "documents.view_all" not in it_admin_perms
    assert "confidential.hr_finance" not in it_admin_perms


def test_auth_login_and_section_project_lifecycle(client: TestClient, db_session: Session):
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"username": "admin", "password": "Admin@2019EC"},
    )
    assert login_resp.status_code == 200
    assert login_resp.json()["must_change_password"] is False
    assert "IT Admin" in login_resp.json()["roles"]

    # Create a new organizational section dynamically
    sec_resp = client.post(
        "/api/v1/sections",
        json={"code": "QA", "name": "Quality Assurance", "description": "QA lab records"},
    )
    assert sec_resp.status_code == 201
    section_id = sec_resp.json()["id"]

    # Create a project under the new section with valid short code
    bad_proj = client.post(
        "/api/v1/projects",
        json={
            "section_id": section_id,
            "code": "QA-01",
            "name": "Bad Code Project",
        },
    )
    assert bad_proj.status_code == 422

    proj_resp = client.post(
        "/api/v1/projects",
        json={
            "section_id": section_id,
            "code": "QA01",
            "name": "Lab Calibration 2019",
            "reference_number": "QA-2019-01",
            "status": "active",
        },
    )
    assert proj_resp.status_code == 201
    assert proj_resp.json()["code"] == "QA01"

    # Admin can edit section short code and project code while project has no documents
    sec_patch = client.patch(f"/api/v1/sections/{section_id}", json={"code": "QALAB"})
    assert sec_patch.status_code == 200
    assert sec_patch.json()["code"] == "QALAB"

    proj_patch = client.patch(f"/api/v1/projects/{proj_resp.json()['id']}", json={"code": "LAB2019"})
    assert proj_patch.status_code == 200
    assert proj_patch.json()["code"] == "LAB2019"

    # Duplicate project code is rejected with 409
    dup_proj = client.post(
        "/api/v1/projects",
        json={
            "section_id": section_id,
            "code": "LAB2019",
            "name": "Another Project",
        },
    )
    assert dup_proj.status_code == 409

    # Section cannot be deleted while it contains a project (FR-02)
    del_resp = client.delete(f"/api/v1/sections/{section_id}")
    assert del_resp.status_code == 409

    # Create a configurable role
    role = db_session.scalar(select(Role).where(Role.name == "Section Manager"))
    assert role is not None
