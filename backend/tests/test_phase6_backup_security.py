import io
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.models import BackupRecord, Role, Section, User, UserRole, UserSection
from app.services.backup_service import restore_backup_artifact


def test_file_backup_verify_tamper_detection_and_restore(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch,
):
    from app.core.config import get_settings

    settings = get_settings()
    monkeypatch.setattr(settings, "STORAGE_ROOT", tmp_path)

    ceo_role = db_session.scalar(select(Role).where(Role.name == "CEO"))
    eng_section = db_session.scalar(select(Section).where(Section.code == "ENG"))
    assert ceo_role and eng_section

    ceo = User(
        username="ceo_bkp",
        full_name="CEO Backup Test",
        password_hash=hash_password("CeoPass2019"),
        is_active=True,
        must_change_password=False,
    )
    db_session.add(ceo)
    db_session.flush()
    db_session.add(UserRole(user_id=ceo.id, role_id=ceo_role.id))
    db_session.commit()

    # Upload a document as CEO so storage/originals contains a real file
    assert client.post("/api/v1/auth/login", json={"username": "ceo_bkp", "password": "CeoPass2019"}).status_code == 200
    years = client.get("/api/v1/ethiopian-years").json()
    doc_types = client.get("/api/v1/document-types").json()
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"

    assert (
        client.post(
            "/api/v1/documents",
            data={
                "title": "Backup Target Doc",
                "ethiopian_year_id": years[0]["id"],
                "section_id": str(eng_section.id),
                "document_type_id": doc_types[0]["id"],
            },
            files=[("files", ("target.pdf", io.BytesIO(pdf_bytes), "application/pdf"))],
        ).status_code
        == 201
    )

    # CEO cannot manage backups (only IT Admin / backups.manage)
    assert client.post("/api/v1/backups", json={"backup_type": "files"}).status_code == 403

    # Switch to IT Admin
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/auth/login", json={"username": "admin", "password": "Admin@2019EC"}).status_code == 200

    create_resp = client.post(
        "/api/v1/backups",
        json={"backup_type": "files", "storage_tier": "local_primary", "notes": "Test snapshot"},
    )
    assert create_resp.status_code == 201
    backup_id = create_resp.json()["id"]
    assert create_resp.json()["status"] == "completed"
    assert create_resp.json()["checksum"] is not None

    verify_resp = client.post(f"/api/v1/backups/{backup_id}/verify")
    assert verify_resp.status_code == 200
    assert verify_resp.json()["status"] == "verified"

    # Restore files into a clean target folder to prove recoverability
    restore_dest = tmp_path / "restored_check"
    restore_dest.mkdir()
    rec = db_session.scalar(select(BackupRecord).where(BackupRecord.id == backup_id))
    assert rec is not None
    restore_backup_artifact(rec, target_storage_root=restore_dest)
    assert any(restore_dest.rglob("*.pdf"))

    # Require explicit confirmation on API restore
    assert (
        client.post(f"/api/v1/backups/{backup_id}/restore", json={"confirm_restore": False}).status_code
        == 400
    )

    # Tamper detection: corrupt the zip archive -> verify must reject with 400
    abs_backup = tmp_path / rec.file_path
    abs_backup.write_bytes(b"corrupted-bytes")
    assert client.post(f"/api/v1/backups/{backup_id}/verify").status_code == 400
