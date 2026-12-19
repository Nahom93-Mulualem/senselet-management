"""Standalone CLI backup & verify utility for Windows Task Scheduler (3-2-1 strategy).

Usage:
    cd backend
    .venv\\Scripts\\python.exe ..\\scripts\\backup_cli.py --type full --verify
"""

import argparse
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from app.db.models import BackupType  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.services.audit import record_audit  # noqa: E402
from app.services.backup_service import create_backup, verify_backup_integrity  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="CDADMS automated backup CLI")
    parser.add_argument("--type", choices=["full", "database", "files"], default="full")
    parser.add_argument("--tier", default="local_primary")
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--notes", default="Scheduled automated backup")
    args = parser.parse_args()

    with SessionLocal() as db:
        record = create_backup(
            db,
            backup_type=BackupType(args.type),
            storage_tier=args.tier,
            initiated_by=None,
            notes=args.notes,
        )
        record_audit(
            db,
            action="BACKUP_RUN",
            entity_type="backup_record",
            entity_id=record.id,
            details={"mode": "cli", "type": args.type, "status": record.status.value},
        )
        if args.verify and record.status.value != "failed":
            ok, msg = verify_backup_integrity(record)
            print(f"Verification: {ok} ({msg})")
        db.commit()
        print(f"Backup {record.id}: status={record.status.value}, path={record.file_path}")
        return 0 if record.status.value != "failed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
