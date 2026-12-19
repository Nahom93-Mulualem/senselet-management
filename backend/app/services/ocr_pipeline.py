import os
import re
import shutil
import statistics
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import (
    DigitizationStatus,
    Document,
    DocumentFile,
    OCRResult,
    OCRStatus,
)
from app.services.storage import resolve_storage_path


@dataclass(frozen=True)
class OCREngineStatus:
    available: bool
    tesseract_cmd: str | None
    languages: list[str]
    has_eng: bool
    has_amh: bool
    error: str | None


@dataclass(frozen=True)
class OCRPageOutput:
    text: str
    confidence: float | None
    source: str  # "embedded_pdf" | "tesseract"
    low_confidence_words: list[dict] = field(default_factory=list)
    flagged_garbled: bool = False


@dataclass(frozen=True)
class OCRExtractionResult:
    text: str
    confidence: float | None
    needs_review: bool
    extraction_source: str  # "embedded_pdf" | "tesseract" | "mixed"
    low_confidence_words: list[dict] = field(default_factory=list)

    def __iter__(self):
        return iter((self.text, self.confidence, self.needs_review))


_PAGE_MARKER_RE = re.compile(r"(?m)^[ \t]*---\s*Page\s+\d+\s*---[ \t]*\r?\n?")
_COMMON_PUNCT = set(".,;:!?()[]{}'\"-/\\+*=&%$#@<>|~`_–—•·።፣፤፥፦፧፨«»")


def strip_page_markers(text: str) -> str:
    """Remove synthetic multi-page markers so they never pollute full-text search."""
    return _PAGE_MARKER_RE.sub("", text).strip()


def _is_ethiopic(ch: str) -> bool:
    cp = ord(ch)
    return (
        0x1200 <= cp <= 0x137F
        or 0x1380 <= cp <= 0x139F
        or 0x2D80 <= cp <= 0x2DDF
        or 0xAB00 <= cp <= 0xAB2F
    )


def _is_pua_or_unreadable(ch: str) -> bool:
    cp = ord(ch)
    if cp == 0xFFFD:
        return True
    if 0xE000 <= cp <= 0xF8FF or 0xF0000 <= cp <= 0x10FFFF:
        return True
    if ch not in ("\n", "\r", "\t") and unicodedata.category(ch) == "Cc":
        return True
    return False


def _is_real_char(ch: str) -> bool:
    if _is_pua_or_unreadable(ch):
        return False
    return unicodedata.category(ch)[0] in ("L", "N")


def _analyze_embedded_page_text(raw_text: str) -> tuple[bool, bool]:
    """
    Decide whether a PDF page's embedded text layer should be used directly.
    Returns (use_embedded, flagged_garbled).
    - Requires >= 30 real alphanumeric/Ethiopic characters.
    - Rejects pages with private-use (legacy non-Unicode Ge'ez fonts) or mostly unreadable chars
      and flags Ethiopic garbled text for OCR + review.
    """
    non_ws = [ch for ch in raw_text if not ch.isspace()]
    if not non_ws:
        return False, False

    pua_or_bad = sum(1 for ch in non_ws if _is_pua_or_unreadable(ch))
    ethiopic_chars = sum(1 for ch in non_ws if _is_ethiopic(ch))
    real_chars = sum(1 for ch in non_ws if _is_real_char(ch))
    unreadable_noise = sum(
        1 for ch in non_ws if not _is_real_char(ch) and ch not in _COMMON_PUNCT
    )

    if pua_or_bad > 0 and (pua_or_bad >= 5 or (pua_or_bad / len(non_ws)) > 0.15):
        return False, True

    if ethiopic_chars > 0 and (unreadable_noise / len(non_ws)) > 0.35:
        return False, True

    if real_chars >= 30:
        return True, False

    return False, False


def resolve_tesseract_cmd() -> str | None:
    """Locate tesseract executable from config, PATH, or standard Windows install path."""
    settings = get_settings()
    if settings.TESSERACT_CMD:
        candidate = Path(settings.TESSERACT_CMD)
        if candidate.is_file():
            return str(candidate)

    on_path = shutil.which("tesseract")
    if on_path:
        return on_path

    windows_default = Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe")
    if windows_default.is_file():
        return str(windows_default)

    return None


def inspect_ocr_engine() -> OCREngineStatus:
    """Check local Tesseract installation and installed English/Amharic traineddata."""
    cmd = resolve_tesseract_cmd()
    if not cmd:
        return OCREngineStatus(
            available=False,
            tesseract_cmd=None,
            languages=[],
            has_eng=False,
            has_amh=False,
            error="Tesseract OCR executable not found on PATH or C:\\Program Files\\Tesseract-OCR\\tesseract.exe.",
        )

    try:
        import pytesseract

        pytesseract.pytesseract.tesseract_cmd = cmd
        langs = sorted(pytesseract.get_languages(config=""))
        return OCREngineStatus(
            available=True,
            tesseract_cmd=cmd,
            languages=langs,
            has_eng="eng" in langs,
            has_amh="amh" in langs,
            error=None,
        )
    except Exception as exc:
        return OCREngineStatus(
            available=False,
            tesseract_cmd=cmd,
            languages=[],
            has_eng=False,
            has_amh=False,
            error=str(exc),
        )


def _apply_exif_orientation(pil_image):
    """Apply EXIF orientation metadata so camera and scanner images are upright before OCR."""
    from PIL import ImageOps

    try:
        return ImageOps.exif_transpose(pil_image)
    except Exception:
        return pil_image


def _auto_orient_pil_image(pil_image, tesseract_cmd: str):
    """Rotate sideways/upside-down scans (90/180/270) using fast downscaled Tesseract OSD."""
    import pytesseract

    upright = _apply_exif_orientation(pil_image)
    try:
        pytesseract.pytesseract.tesseract_cmd = tesseract_cmd
        osd_sample = upright.copy()
        osd_sample.thumbnail((1200, 1200))
        osd = pytesseract.image_to_osd(osd_sample, output_type=pytesseract.Output.DICT)
        rotate = int(osd.get("rotate", 0) or 0)
        conf = float(osd.get("orientation_conf", 0) or 0)
        if rotate in (90, 180, 270) and conf >= 1.5:
            return upright.rotate(-rotate, expand=True)
    except Exception:
        pass
    return upright


def preprocess_pil_image(pil_image):
    """Prepare scan for Tesseract: grayscale, contrast normalization, and long table-border suppression."""
    import cv2
    import numpy as np
    from PIL import Image

    rgb = pil_image.convert("RGB")
    arr = np.array(rgb)
    gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)

    # Upscale low-res images so small table text reaches ~30px cap height
    h, w = gray.shape[:2]
    if w < 1600:
        scale = min(2.0, 1800.0 / max(w, 1))
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
        h, w = gray.shape[:2]

    # Gentle contrast stretch without blurring small glyphs
    clahe = cv2.createCLAHE(clipLimit=1.5, tileGridSize=(8, 8))
    enhanced = clahe.apply(gray)

    # Suppress only long continuous table grid lines without dilating into nearby text or underlines
    inv = cv2.threshold(enhanced, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)[1]
    horiz_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(220, w // 6), 1))
    vert_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(180, h // 8)))
    horiz_lines = cv2.morphologyEx(inv, cv2.MORPH_OPEN, horiz_kernel, iterations=1)
    vert_lines = cv2.morphologyEx(inv, cv2.MORPH_OPEN, vert_kernel, iterations=1)
    table_mask = cv2.bitwise_or(horiz_lines, vert_lines)
    enhanced[table_mask > 0] = 255

    return Image.fromarray(enhanced)


def _run_tesseract_on_image(
    pil_image,
    language_hint: str,
    tesseract_cmd: str,
    page_number: int = 1,
    confidence_threshold: float = 65.0,
) -> OCRPageOutput:
    import pytesseract

    pytesseract.pytesseract.tesseract_cmd = tesseract_cmd
    oriented = _auto_orient_pil_image(pil_image, tesseract_cmd)
    processed = preprocess_pil_image(oriented)

    data = pytesseract.image_to_data(
        processed,
        lang=language_hint,
        config="--oem 3 --psm 3",
        output_type=pytesseract.Output.DICT,
    )

    confidences: list[float] = []
    low_conf_words: list[dict] = []
    texts = data.get("text", [])
    confs = data.get("conf", [])
    blocks = data.get("block_num", [])
    pars = data.get("par_num", [])
    lines = data.get("line_num", [])

    line_map: dict[tuple[int, int, int], list[str]] = {}
    for idx, word in enumerate(texts):
        cleaned = (word or "").strip()
        if not cleaned:
            continue
        key = (
            int(blocks[idx]) if idx < len(blocks) else 0,
            int(pars[idx]) if idx < len(pars) else 0,
            int(lines[idx]) if idx < len(lines) else 0,
        )
        line_map.setdefault(key, []).append(cleaned)
        if idx < len(confs):
            try:
                conf_val = float(confs[idx])
                if conf_val >= 0:
                    confidences.append(conf_val)
                    if conf_val < confidence_threshold and any(_is_real_char(c) for c in cleaned):
                        low_conf_words.append(
                            {
                                "word": cleaned[:80],
                                "confidence": round(conf_val, 1),
                                "page": page_number,
                            }
                        )
            except (TypeError, ValueError):
                pass

    rendered_lines: list[str] = []
    prev_bp: tuple[int, int] | None = None
    for (blk, par, _ln), line_words in line_map.items():
        bp = (blk, par)
        if prev_bp is not None and bp != prev_bp:
            rendered_lines.append("")
        rendered_lines.append(" ".join(line_words))
        prev_bp = bp

    full_text = "\n".join(rendered_lines).strip()
    avg_conf = round(statistics.fmean(confidences), 2) if confidences else 0.0

    return OCRPageOutput(
        text=full_text,
        confidence=avg_conf,
        source="tesseract",
        low_confidence_words=low_conf_words,
    )


def _resolve_ocr_engine(language_hint: str) -> tuple[OCREngineStatus, str, bool]:
    engine = inspect_ocr_engine()
    if not engine.available or not engine.tesseract_cmd:
        raise RuntimeError(engine.error or "Tesseract OCR is not available.")

    effective_lang = language_hint
    forced_review = False
    if language_hint == "eng+amh":
        if not engine.has_eng and not engine.has_amh:
            raise RuntimeError("Neither English (eng) nor Amharic (amh) Tesseract traineddata is installed.")
        if engine.has_eng and not engine.has_amh:
            effective_lang = "eng"
            forced_review = True
        elif engine.has_amh and not engine.has_eng:
            effective_lang = "amh"
            forced_review = True
    elif language_hint == "amh" and not engine.has_amh:
        raise RuntimeError(
            "Tesseract Amharic language pack (amh.traineddata) is missing. "
            "Install 'amh' tessdata or choose English/Mixed OCR mode."
        )
    elif language_hint == "eng" and not engine.has_eng:
        raise RuntimeError("Tesseract English language pack (eng.traineddata) is missing.")

    return engine, effective_lang, forced_review


def extract_text_from_file(
    file_path: Path,
    mime_type: str,
    language_hint: str = "eng+amh",
) -> OCRExtractionResult:
    """
    Extract text from PDF, JPG, PNG, or TIFF without modifying the source file.
    - Embedded PDF pages with >= 30 readable characters use PyMuPDF directly (no Tesseract, no fake confidence).
    - Scanned/image pages or garbled/PUA PDF pages fall back to Tesseract OCR.
    """
    from PIL import Image

    settings = get_settings()
    forced_review = False
    page_outputs: list[OCRPageOutput] = []

    if mime_type == "application/pdf":
        import fitz

        engine_ctx: tuple[OCREngineStatus, str, bool] | None = None
        with fitz.open(file_path) as pdf:
            if len(pdf) == 0:
                raise RuntimeError("PDF file contains no pages.")
            for page_idx, page in enumerate(pdf, start=1):
                embedded_raw = (page.get_text("text") or "").strip()
                use_embedded, flagged_garbled = _analyze_embedded_page_text(embedded_raw)
                if use_embedded:
                    page_outputs.append(
                        OCRPageOutput(
                            text=embedded_raw,
                            confidence=None,
                            source="embedded_pdf",
                        )
                    )
                else:
                    if engine_ctx is None:
                        engine_ctx = _resolve_ocr_engine(language_hint)
                    engine, effective_lang, engine_forced_review = engine_ctx
                    forced_review = forced_review or engine_forced_review
                    pix = page.get_pixmap(dpi=300)
                    img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                    ocr_out = _run_tesseract_on_image(
                        img,
                        effective_lang,
                        engine.tesseract_cmd or "",
                        page_number=page_idx,
                        confidence_threshold=settings.OCR_CONFIDENCE_THRESHOLD,
                    )
                    page_outputs.append(
                        OCRPageOutput(
                            text=ocr_out.text,
                            confidence=ocr_out.confidence,
                            source="tesseract",
                            low_confidence_words=ocr_out.low_confidence_words,
                            flagged_garbled=flagged_garbled,
                        )
                    )
    elif mime_type == "image/tiff":
        engine, effective_lang, forced_review = _resolve_ocr_engine(language_hint)
        with Image.open(file_path) as img:
            frames = getattr(img, "n_frames", 1)
            for idx in range(frames):
                img.seek(idx)
                page_outputs.append(
                    _run_tesseract_on_image(
                        img.copy(),
                        effective_lang,
                        engine.tesseract_cmd or "",
                        page_number=idx + 1,
                        confidence_threshold=settings.OCR_CONFIDENCE_THRESHOLD,
                    )
                )
    else:
        engine, effective_lang, forced_review = _resolve_ocr_engine(language_hint)
        with Image.open(file_path) as img:
            page_outputs.append(
                _run_tesseract_on_image(
                    img,
                    effective_lang,
                    engine.tesseract_cmd or "",
                    page_number=1,
                    confidence_threshold=settings.OCR_CONFIDENCE_THRESHOLD,
                )
            )

    combined_pages: list[str] = []
    confs: list[float] = []
    low_words: list[dict] = []
    sources: set[str] = set()
    any_garbled = False

    for idx, out in enumerate(page_outputs, start=1):
        sources.add(out.source)
        if out.flagged_garbled:
            any_garbled = True
        if len(page_outputs) > 1:
            combined_pages.append(f"--- Page {idx} ---\n{out.text}")
        else:
            combined_pages.append(out.text)
        if out.confidence is not None:
            confs.append(out.confidence)
        for item in out.low_confidence_words:
            if len(low_words) < 100:
                low_words.append(item)

    if sources == {"embedded_pdf"}:
        extraction_source = "embedded_pdf"
    elif sources == {"tesseract"}:
        extraction_source = "tesseract"
    else:
        extraction_source = "mixed"

    combined_text = "\n\n".join(part for part in combined_pages if part.strip()).strip()
    avg_confidence: float | None = round(statistics.fmean(confs), 2) if confs else None

    real_char_count = sum(1 for ch in strip_page_markers(combined_text) if _is_real_char(ch))
    needs_review = (
        forced_review
        or any_garbled
        or not combined_text
        or real_char_count < 15
        or (avg_confidence is not None and avg_confidence < settings.OCR_CONFIDENCE_THRESHOLD)
    )
    return OCRExtractionResult(
        text=combined_text,
        confidence=avg_confidence,
        needs_review=needs_review,
        extraction_source=extraction_source,
        low_confidence_words=low_words,
    )


def update_ocr_search_vector(db: Session, ocr_result: OCRResult, document: Document) -> None:
    """Recompute PostgreSQL tsvector combining document metadata and extracted text (excluding synthetic page markers)."""
    raw_body = ocr_result.extracted_text_corrected or ocr_result.extracted_text_raw or ""
    text_body = strip_page_markers(raw_body)
    metadata_text = " ".join(
        part
        for part in [
            document.document_uid,
            document.title,
            document.reference_number or "",
            document.description or "",
        ]
        if part
    )
    combined = f"{metadata_text}\n{text_body}".strip()
    ocr_result.search_vector = func.to_tsvector("english", combined).op("||")(
        func.to_tsvector("simple", combined)
    )


def process_ocr_job(db: Session, ocr_result: OCRResult) -> OCRResult:
    """Execute OCR for a single OCRResult record and persist status, text, and search_vector."""
    doc_file = db.scalar(select(DocumentFile).where(DocumentFile.id == ocr_result.document_file_id))
    document = db.scalar(select(Document).where(Document.id == ocr_result.document_id))
    if not doc_file or not document:
        ocr_result.status = OCRStatus.FAILED
        ocr_result.error_message = "Associated document or file record is missing."
        return ocr_result

    ocr_result.status = OCRStatus.PROCESSING
    ocr_result.error_message = None
    # Commit Processing state early when not inside an active test SAVEPOINT so UI polling sees live progress
    if not db.in_nested_transaction():
        db.commit()
    else:
        db.flush()

    try:
        abs_path = resolve_storage_path(doc_file.storage_path)
        outcome = extract_text_from_file(
            abs_path,
            doc_file.mime_type,
            language_hint=ocr_result.language_hint,
        )
        if isinstance(outcome, OCRExtractionResult):
            text = outcome.text
            confidence = outcome.confidence
            needs_review = outcome.needs_review
            ocr_result.extraction_source = outcome.extraction_source
            ocr_result.low_confidence_words = outcome.low_confidence_words
        else:
            text, confidence, needs_review = outcome
            ocr_result.extraction_source = "tesseract"
            ocr_result.low_confidence_words = []

        ocr_result.extracted_text_raw = text
        ocr_result.confidence_score = confidence
        ocr_result.needs_manual_review = needs_review
        ocr_result.status = OCRStatus.REQUIRES_REVIEW if needs_review else OCRStatus.COMPLETED
        ocr_result.processed_at = datetime.now(timezone.utc)
        update_ocr_search_vector(db, ocr_result, document)

        db.flush()
        remaining_active = db.scalar(
            select(func.count(OCRResult.id)).where(
                OCRResult.document_id == document.id,
                OCRResult.status.in_([OCRStatus.PENDING, OCRStatus.PROCESSING]),
            )
        )
        if not remaining_active and document.digitization_status in (
            DigitizationStatus.IDENTIFIED,
            DigitizationStatus.SCANNED,
            DigitizationStatus.UPLOADED,
        ):
            document.digitization_status = DigitizationStatus.OCR_COMPLETED
    except Exception as exc:
        ocr_result.status = OCRStatus.FAILED
        ocr_result.needs_manual_review = True
        ocr_result.error_message = str(exc)[:2000]
        ocr_result.processed_at = datetime.now(timezone.utc)

    return ocr_result


def run_background_ocr_for_document(document_id) -> None:
    """Claim and process pending OCRResult rows for a document safely with SKIP LOCKED."""
    from app.db.session import SessionLocal

    with SessionLocal() as db:
        while True:
            job = db.scalar(
                select(OCRResult)
                .where(
                    OCRResult.document_id == document_id,
                    OCRResult.status == OCRStatus.PENDING,
                )
                .order_by(OCRResult.created_at.asc())
                .with_for_update(skip_locked=True)
                .limit(1)
            )
            if not job:
                break
            process_ocr_job(db, job)
            db.commit()
