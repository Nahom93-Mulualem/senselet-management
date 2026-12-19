"""Add unique uppercase project code, case-insensitive section+name uniqueness, and STO/TRL section codes.

Revision ID: 0003_project_code_and_section_codes
Revises: 0002_document_mistaken_flag_and_restore
Create Date: 2026-12-19
"""
import re
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0003_project_section_codes"
down_revision: Union[str, None] = "0002_mistaken_flag_restore"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_KNOWN_CODES = {
    "adeday": "ADE",
    "aweshera": "AWE",
}


def _derive_project_code(name: str, used: set[str], idx: int) -> str:
    low = name.strip().lower()
    base = _KNOWN_CODES.get(low)
    if not base:
        cleaned = re.sub(r"[^A-Za-z0-9]+", "", name).upper()
        base = cleaned[:8] if len(cleaned) >= 2 else f"PRJ{idx:02d}"
    candidate = base[:8]
    suffix = 1
    while candidate in used:
        suffix_str = str(suffix)
        candidate = f"{base[: max(2, 8 - len(suffix_str))]}{suffix_str}"
        suffix += 1
    used.add(candidate)
    return candidate


def upgrade() -> None:
    bind = op.get_bind()

    # 1. Add projects.code nullable first so existing rows can be backfilled safely
    op.add_column("projects", sa.Column("code", sa.String(length=8), nullable=True))

    rows = bind.execute(sa.text("SELECT id, name FROM projects ORDER BY created_at, id")).fetchall()
    used_codes: set[str] = set()
    for idx, row in enumerate(rows, start=1):
        code = _derive_project_code(row.name, used_codes, idx)
        bind.execute(
            sa.text("UPDATE projects SET code = :code WHERE id = :id"),
            {"code": code, "id": row.id},
        )

    op.alter_column("projects", "code", existing_type=sa.String(length=8), nullable=False)
    op.create_unique_constraint("uq_projects_code", "projects", ["code"])
    op.create_check_constraint(
        "ck_project_code_format",
        "projects",
        "code ~ '^[A-Z0-9]{2,8}$'",
    )
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_projects_section_lower_name "
        "ON projects (section_id, lower(name))"
    )

    # 2. Align Store -> STO and Transport and Logistics -> TRL when target codes are unused
    op.execute(
        """
        UPDATE sections
        SET code = 'STO'
        WHERE code = 'STR'
          AND NOT EXISTS (SELECT 1 FROM sections s2 WHERE s2.code = 'STO')
        """
    )
    op.execute(
        """
        UPDATE sections
        SET code = 'TRL'
        WHERE code = 'TRN'
          AND NOT EXISTS (SELECT 1 FROM sections s2 WHERE s2.code = 'TRL')
        """
    )


def downgrade() -> None:
    op.execute(
        """
        UPDATE sections
        SET code = 'STR'
        WHERE code = 'STO'
          AND NOT EXISTS (SELECT 1 FROM sections s2 WHERE s2.code = 'STR')
        """
    )
    op.execute(
        """
        UPDATE sections
        SET code = 'TRN'
        WHERE code = 'TRL'
          AND NOT EXISTS (SELECT 1 FROM sections s2 WHERE s2.code = 'TRN')
        """
    )
    op.execute("DROP INDEX IF EXISTS ix_projects_section_lower_name")
    op.drop_constraint("ck_project_code_format", "projects", type_="check")
    op.drop_constraint("uq_projects_code", "projects", type_="unique")
    op.drop_column("projects", "code")
