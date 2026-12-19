"""PostgreSQL-backed asynchronous OCR worker for offline LAN deployments.

Run standalone:
    python -m app.workers.ocr_worker
"""

import logging
import time

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import OCRResult, OCRStatus
from app.db.session import SessionLocal
from app.services.ocr_pipeline import process_ocr_job

logger = logging.getLogger("cdadms.ocr_worker")


def process_pending_batch(db: Session, limit: int = 10) -> int:
    """Claim up to `limit` pending OCR jobs using SKIP LOCKED and process them."""
    processed = 0
    for _ in range(limit):
        job = db.scalar(
            select(OCRResult)
            .where(OCRResult.status == OCRStatus.PENDING)
            .order_by(OCRResult.created_at.asc())
            .with_for_update(skip_locked=True)
            .limit(1)
        )
        if not job:
            break
        process_ocr_job(db, job)
        db.commit()
        processed += 1
    return processed


def run_worker_loop(poll_interval_seconds: float = 3.0) -> None:
    """Continuously poll PostgreSQL for pending OCR jobs."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    logger.info("CDADMS OCR worker started (polling every %.1fs)", poll_interval_seconds)
    while True:
        try:
            with SessionLocal() as db:
                count = process_pending_batch(db, limit=10)
                if count:
                    logger.info("Processed %d OCR job(s).", count)
        except Exception as exc:
            logger.exception("OCR worker iteration failed: %s", exc)
        time.sleep(poll_interval_seconds)


if __name__ == "__main__":
    run_worker_loop()
