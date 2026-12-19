import io
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.models import Role, Section, User, UserRole, UserSection


def test_bilingual_fulltext_search_and_permission_isolation(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch,
):
    from app.core.config import get_settings

    settings = get_settings()
    monkeypatch.setattr(settings, "STORAGE_ROOT", tmp_path)

    eng_section = db_session.scalar(select(Section).where(Section.code == "ENG"))
    fin_section = db_session.scalar(select(Section).where(Section.code == "FIN"))
    ceo_role = db_session.scalar(select(Role).where(Role.name == "CEO"))
    emp_role = db_session.scalar(select(Role).where(Role.name == "Section Employee"))
    assert eng_section and fin_section and ceo_role and emp_role

    ceo = User(
        username="ceo_search",
        full_name="CEO Search",
        password_hash=hash_password("CeoPass2019"),
        is_active=True,
        must_change_password=False,
    )
    eng_emp = User(
        username="eng_emp",
        full_name="Engineering Employee",
        password_hash=hash_password("EmpPass2019"),
        is_active=True,
        must_change_password=False,
    )
    db_session.add_all([ceo, eng_emp])
    db_session.flush()
    db_session.add(UserRole(user_id=ceo.id, role_id=ceo_role.id))
    db_session.add(UserRole(user_id=eng_emp.id, role_id=emp_role.id))
    db_session.add(UserSection(user_id=eng_emp.id, section_id=eng_section.id, is_primary=True))
    db_session.commit()

    assert client.post("/api/v1/auth/login", json={"username": "ceo_search", "password": "CeoPass2019"}).status_code == 200
    years = client.get("/api/v1/ethiopian-years").json()
    doc_types = client.get("/api/v1/document-types").json()
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"

    # 1. Engineering Internal document with bilingual English + Amharic OCR text
    eng_doc = client.post(
        "/api/v1/documents",
        data={
            "title": "Crusher Foundation Drawing",
            "ethiopian_year_id": years[2]["id"],
            "section_id": str(eng_section.id),
            "document_type_id": doc_types[0]["id"],
            "confidentiality_level": "Internal",
            "reference_number": "ENG-2003-88",
        },
        files=[("files", ("foundation.pdf", io.BytesIO(pdf_bytes), "application/pdf"))],
    ).json()

    assert (
        client.put(
            f"/api/v1/ocr/results/{eng_doc['ocr_result_id']}/review",
            json={
                "corrected_text": "Reinforcement steel schedule\nየምህንድስና ሪፖርት እና የግንባታ መለኪያ",
                "mark_verified": True,
                "needs_manual_review": False,
            },
        ).status_code
        == 200
    )

    # 2. Finance Highly Confidential document containing the same keyword
    fin_doc = client.post(
        "/api/v1/documents",
        data={
            "title": "Confidential Finance Audit Schedule",
            "ethiopian_year_id": years[2]["id"],
            "section_id": str(fin_section.id),
            "document_type_id": doc_types[0]["id"],
            "confidentiality_level": "Highly Confidential",
            "reference_number": "FIN-2003-99",
        },
        files=[("files", ("fin_audit.pdf", io.BytesIO(pdf_bytes), "application/pdf"))],
    ).json()

    assert (
        client.put(
            f"/api/v1/ocr/results/{fin_doc['ocr_result_id']}/review",
            json={
                "corrected_text": "Reinforcement steel budget allocation",
                "mark_verified": True,
                "needs_manual_review": False,
            },
        ).status_code
        == 200
    )

    # CEO searches English OCR keyword -> sees both
    ceo_res = client.get("/api/v1/search?q=Reinforcement").json()
    assert ceo_res["total"] == 2

    # CEO searches Amharic OCR text -> finds Engineering document with snippet
    amh_res = client.get("/api/v1/search", params={"q": "የምህንድስና"}).json()
    assert amh_res["total"] == 1
    assert amh_res["items"][0]["id"] == eng_doc["id"]
    assert "OCR Text" in amh_res["items"][0]["matched_in"]

    # Switch to Engineering Employee -> must only see Engineering Internal doc, NEVER Finance Highly Confidential
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/auth/login", json={"username": "eng_emp", "password": "EmpPass2019"}).status_code == 200

    emp_res = client.get("/api/v1/search?q=Reinforcement").json()
    assert emp_res["total"] == 1
    assert emp_res["items"][0]["id"] == eng_doc["id"]
