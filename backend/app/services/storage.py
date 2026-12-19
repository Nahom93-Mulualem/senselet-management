import hashlib
import re
import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile, status

from app.core.config import get_settings

ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".tif", ".tiff"}

MIME_BY_EXTENSION = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".tif": "image/tiff",
    ".tiff": "image/tiff",
}


def sanitize_token(value: str | None, fallback: str = "NA", max_len: int = 16) -> str:
    """Normalize a metadata segment into a compact alphanumeric token."""
    if not value:
        return fallback
    cleaned = re.sub(r"[^A-Za-z0-9]+", "", value.strip())
    return cleaned[:max_len] or fallback


def build_canonical_name(
    *,
    ec_year: int,
    section_code: str,
    project_code: str | None,
    document_type_code: str,
    reference_number: str | None,
    fallback_seq: str,
) -> str:
    """Build concise SRS Section 9 name: YEAR_SECTION_PROJECT_DOCTYPE_REF (e.g. 2001EC_ENG_GEN_ARCDRW_0001)."""
    year_part = f"{ec_year}EC"
    section_part = sanitize_token(section_code, "SEC", max_len=8).upper()
    project_part = sanitize_token(project_code, "GEN", max_len=12).upper()
    doc_type_part = sanitize_token(document_type_code, "DOC", max_len=10).upper()
    ref_part = sanitize_token(reference_number, fallback_seq, max_len=16).upper()
    return f"{year_part}_{section_part}_{project_part}_{doc_type_part}_{ref_part}"


def sanitize_canonical_name(raw_name: str) -> str:
    """Validate and clean a user-edited archive file name stem (no extension or path separators)."""
    stem = Path(raw_name.strip()).stem if "." in raw_name.strip() else raw_name.strip()
    cleaned = re.sub(r"[^A-Za-z0-9_-]+", "_", stem).strip("_")
    if len(cleaned) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Archive file name must contain at least 2 letters or digits.",
        )
    return cleaned[:120]


def detect_valid_mime(header: bytes, extension: str) -> str:
    """Verify file magic bytes against allowed PDF/JPG/PNG/TIFF signatures."""
    ext = extension.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file type. Allowed formats: PDF, JPG/JPEG, PNG, TIFF.",
        )

    if ext == ".pdf" and b"%PDF-" in header[:1024]:
        return "application/pdf"
    if ext in {".jpg", ".jpeg"} and header.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if ext == ".png" and header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if ext in {".tif", ".tiff"} and (
        header.startswith(b"II*\x00")
        or header.startswith(b"MM\x00*")
        or header.startswith(b"II+\x00")
        or header.startswith(b"MM\x00+")
    ):
        return "image/tiff"

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=f"File content does not match the {ext} format signature.",
    )


def count_pages(file_path: Path, mime_type: str) -> int:
    """Return page count for PDFs/TIFFs or 1 for single-frame images."""
    if mime_type == "application/pdf":
        try:
            import fitz  # PyMuPDF

            with fitz.open(file_path) as pdf:
                return max(1, len(pdf))
        except Exception:
            return 1

    if mime_type == "image/tiff":
        try:
            from PIL import Image

            with Image.open(file_path) as img:
                return getattr(img, "n_frames", 1)
        except Exception:
            return 1

    return 1


async def save_immutable_upload(
    upload: UploadFile,
    *,
    ec_year: int,
    section_code: str,
    canonical_stem: str,
) -> dict:
    """Stream an uploaded file safely to local controlled storage without altering original bytes."""
    settings = get_settings()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    original_filename = Path(upload.filename or "document.bin").name
    ext = Path(original_filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file extension '{ext}'. Allowed: PDF, JPG, JPEG, PNG, TIFF.",
        )

    rel_dir = Path("originals") / f"{ec_year}EC" / sanitize_token(section_code, "GEN")
    abs_dir = settings.STORAGE_ROOT / rel_dir
    abs_dir.mkdir(parents=True, exist_ok=True)

    unique_suffix = uuid.uuid4().hex[:8]
    stored_filename = f"{canonical_stem}_{unique_suffix}{ext}"
    abs_path = abs_dir / stored_filename
    rel_path = (rel_dir / stored_filename).as_posix()

    sha256 = hashlib.sha256()
    total_bytes = 0
    header = bytearray()

    try:
        with abs_path.open("wb") as out_file:
            while True:
                chunk = await upload.read(1024 * 1024)
                if not chunk:
                    break
                if len(header) < 1024:
                    needed = 1024 - len(header)
                    header.extend(chunk[:needed])
                total_bytes += len(chunk)
                if total_bytes > max_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"File '{original_filename}' exceeds {settings.MAX_UPLOAD_SIZE_MB} MB limit.",
                    )
                sha256.update(chunk)
                out_file.write(chunk)

        if total_bytes == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Uploaded file '{original_filename}' is empty.",
            )

        mime_type = detect_valid_mime(bytes(header), ext)
    except Exception:
        if abs_path.exists():
            abs_path.unlink(missing_ok=True)
        raise

    page_count = count_pages(abs_path, mime_type)

    return {
        "original_filename": original_filename,
        "stored_filename": stored_filename,
        "storage_path": rel_path,
        "mime_type": mime_type,
        "file_size_bytes": total_bytes,
        "sha256_checksum": sha256.hexdigest(),
        "page_count": page_count,
    }


def resolve_storage_path(relative_path: str) -> Path:
    """Safely resolve a stored relative path within STORAGE_ROOT, preventing path traversal."""
    settings = get_settings()
    root = settings.STORAGE_ROOT.resolve()
    candidate = (root / relative_path).resolve()
    if root not in candidate.parents and candidate != root:
        raise HTTPException(status_code=403, detail="Invalid storage path.")
    if not candidate.is_file():
        raise HTTPException(status_code=404, detail="Stored file not found on disk.")
    return candidate
