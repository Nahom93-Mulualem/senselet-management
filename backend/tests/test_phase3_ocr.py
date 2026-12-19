import io
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.models import (
    DigitizationStatus,
    Document,
    OCRResult,
    OCRReviewHistory,
    OCRStatus,
    Role,
    Section,
    User,
    UserRole,
    UserSection,
)
from app.workers.ocr_worker import process_pending_batch


def test_ocr_worker_and_bilingual_review_workflow(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch,
):
    from app.core.config import get_settings
    from app.services import ocr_pipeline

    settings = get_settings()
    monkeypatch.setattr(settings, "STORAGE_ROOT", tmp_path)

    eng_section = db_session.scalar(select(Section).where(Section.code == "ENG"))
    records_role = db_session.scalar(select(Role).where(Role.name == "Records Officer"))
    assert eng_section is not None and records_role is not None

    officer = User(
        username="records_officer",
        full_name="Records Officer",
        password_hash=hash_password("Records2019"),
        is_active=True,
        must_change_password=False,
    )
    db_session.add(officer)
    db_session.flush()
    db_session.add(UserRole(user_id=officer.id, role_id=records_role.id))
    db_session.add(UserSection(user_id=officer.id, section_id=eng_section.id, is_primary=True))
    db_session.commit()

    assert (
        client.post(
            "/api/v1/auth/login",
            json={"username": "records_officer", "password": "Records2019"},
        ).status_code
        == 200
    )

    years = client.get("/api/v1/ethiopian-years").json()
    doc_types = client.get("/api/v1/document-types").json()

    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"
    upload_resp = client.post(
        "/api/v1/documents",
        data={
            "title": "Bridge Structural Calculation 2001",
            "ethiopian_year_id": years[0]["id"],
            "section_id": str(eng_section.id),
            "document_type_id": doc_types[0]["id"],
            "confidentiality_level": "Internal",
            "reference_number": "ENG-001",
        },
        files=[("files", ("bridge.pdf", io.BytesIO(pdf_bytes), "application/pdf"))],
    )
    assert upload_resp.status_code == 201
    doc_id = upload_resp.json()["id"]
    ocr_result_id = upload_resp.json()["ocr_result_id"]
    assert ocr_result_id is not None

    # Mock OCR extraction returning low confidence to verify Requires Review flagging
    monkeypatch.setattr(
        ocr_pipeline,
        "extract_text_from_file",
        lambda path, mime, language_hint="eng+amh": ("Draft text የምህንድስና ሪፖርት", 52.0, True),
    )

    processed = process_pending_batch(db_session, limit=5)
    assert processed == 1

    ocr_row = db_session.scalar(select(OCRResult).where(OCRResult.id == ocr_result_id))
    assert ocr_row is not None
    assert ocr_row.status == OCRStatus.REQUIRES_REVIEW
    assert ocr_row.needs_manual_review is True

    # Reviewer corrects English + Amharic text and verifies document
    review_resp = client.put(
        f"/api/v1/ocr/results/{ocr_result_id}/review",
        json={
            "corrected_text": "Bridge Structural Calculation\nየምህንድስና ሪፖርት 2001 ዓ.ም.",
            "review_note": "Verified Amharic and English headers",
            "mark_verified": True,
            "needs_manual_review": False,
        },
    )
    assert review_resp.status_code == 200
    body = review_resp.json()
    assert body["status"] == "Completed"
    assert body["digitization_status"] == "Verified"
    assert len(body["history"]) == 1
    assert body["history"][0]["review_note"] == "Verified Amharic and English headers"

    doc = db_session.scalar(select(Document).where(Document.id == doc_id))
    assert doc is not None and doc.digitization_status == DigitizationStatus.VERIFIED
    assert doc.verified_by is not None and doc.verified_at is not None
    history = db_session.scalars(
        select(OCRReviewHistory).where(OCRReviewHistory.ocr_result_id == ocr_result_id)
    ).all()
    assert len(history) == 1

    # Editing text of a Verified document without verifying reopens status to Requires Review and writes audit log
    reedit_resp = client.put(
        f"/api/v1/ocr/results/{ocr_result_id}/review",
        json={
            "corrected_text": "Bridge Structural Calculation\nUpdated line",
            "review_note": "Minor typo edit after verification",
            "mark_verified": False,
            "needs_manual_review": False,
        },
    )
    assert reedit_resp.status_code == 200
    assert reedit_resp.json()["status"] == "Requires Review"
    assert reedit_resp.json()["needs_manual_review"] is True

    from app.db.models import AuditLog

    reopen_log = db_session.scalar(
        select(AuditLog).where(
            AuditLog.document_id == doc_id,
            AuditLog.action == "OCR_REOPENED_FOR_REVIEW",
        )
    )
    assert reopen_log is not None


def test_embedded_pdf_extraction_mixed_pua_and_page_marker_stripping(tmp_path: Path, monkeypatch):
    import fitz
    from app.services import ocr_pipeline

    # Create a 2-page PDF: Page 1 has >= 30 real embedded characters; Page 2 is blank (needs OCR)
    embedded_pdf = tmp_path / "embedded_only.pdf"
    doc1 = fitz.open()
    p1 = doc1.new_page()
    p1.insert_text((72, 72), "Senselet Construction PLC Purchase Order PO-000047 Diesel 570 Liters Total Amount")
    doc1.save(embedded_pdf)
    doc1.close()

    # Even if Tesseract is completely missing, embedded-only PDF must succeed without invoking Tesseract
    monkeypatch.setattr(ocr_pipeline, "inspect_ocr_engine", lambda: (_ for _ in ()).throw(AssertionError("Tesseract should not run")))
    res1 = ocr_pipeline.extract_text_from_file(embedded_pdf, "application/pdf", "eng+amh")
    assert res1.extraction_source == "embedded_pdf"
    assert res1.confidence is None
    assert res1.needs_review is False
    assert "PO-000047" in res1.text

    # Private-use / unreadable Ethiopic layer detection
    use_emb, flagged = ocr_pipeline._analyze_embedded_page_text("አማርኛ \uE001\uE002\uE003\uE004\uE005\uE006")
    assert use_emb is False
    assert flagged is True

    # Page markers stripped from searchable text
    cleaned = ocr_pipeline.strip_page_markers("--- Page 1 ---\nHello world\n\n--- Page 2 ---\nSecond body")
    assert "--- Page" not in cleaned
    assert "Hello world" in cleaned and "Second body" in cleaned

    # Mixed PDF (page 1 embedded, page 2 image/blank -> falls back to Tesseract)
    mixed_pdf = tmp_path / "mixed.pdf"
    doc2 = fitz.open()
    mp1 = doc2.new_page()
    mp1.insert_text((72, 72), "Embedded contract text section Engineering Project Adeday 2016 EC")
    doc2.new_page()  # Blank page (<30 real chars)
    doc2.save(mixed_pdf)
    doc2.close()

    monkeypatch.setattr(
        ocr_pipeline,
        "inspect_ocr_engine",
        lambda: ocr_pipeline.OCREngineStatus(
            available=True,
            tesseract_cmd="tesseract",
            languages=["eng", "amh"],
            has_eng=True,
            has_amh=True,
            error=None,
        ),
    )
    monkeypatch.setattr(
        ocr_pipeline,
        "_run_tesseract_on_image",
        lambda img, lang, cmd, page_number=1, confidence_threshold=65.0: ocr_pipeline.OCRPageOutput(
            text="Scanned appendix text",
            confidence=72.5,
            source="tesseract",
            low_confidence_words=[{"word": "appendix", "confidence": 55.0, "page": page_number}],
        ),
    )
    res2 = ocr_pipeline.extract_text_from_file(mixed_pdf, "application/pdf", "eng+amh")
    assert res2.extraction_source == "mixed"
    assert res2.confidence == 72.5
    assert len(res2.low_confidence_words) == 1
    assert res2.low_confidence_words[0]["page"] == 2
