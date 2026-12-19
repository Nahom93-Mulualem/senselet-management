"""Add extraction_source and low_confidence_words metadata to ocr_results.

Revision ID: 0004_ocr_source_low_conf
Revises: 0003_project_section_codes
Create Date: 2026-12-19
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004_ocr_source_low_conf"
down_revision: Union[str, None] = "0003_project_section_codes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("ocr_results", sa.Column("extraction_source", sa.String(length=24), nullable=True))
    op.add_column(
        "ocr_results",
        sa.Column("low_confidence_words", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("ocr_results", "low_confidence_words")
    op.drop_column("ocr_results", "extraction_source")
