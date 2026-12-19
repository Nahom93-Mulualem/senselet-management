"""Add mistaken upload flagging and deactivation/restoration metadata to documents.

Revision ID: 0002_document_mistaken_flag_and_restore
Revises: 0001_initial_schema
Create Date: 2026-12-19
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002_mistaken_flag_restore"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "documents",
        sa.Column("is_flagged_mistaken", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column("documents", sa.Column("mistaken_reason", sa.Text(), nullable=True))
    op.add_column(
        "documents",
        sa.Column(
            "flagged_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column("documents", sa.Column("flagged_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "documents",
        sa.Column(
            "deactivated_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column("documents", sa.Column("deactivated_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("documents", sa.Column("deactivation_reason", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "deactivation_reason")
    op.drop_column("documents", "deactivated_at")
    op.drop_column("documents", "deactivated_by")
    op.drop_column("documents", "flagged_at")
    op.drop_column("documents", "flagged_by")
    op.drop_column("documents", "mistaken_reason")
    op.drop_column("documents", "is_flagged_mistaken")
