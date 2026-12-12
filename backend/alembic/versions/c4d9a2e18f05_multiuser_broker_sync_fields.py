"""multiuser_broker_sync_fields

Revision ID: c4d9a2e18f05
Revises: b3c8f1d92e41
Create Date: 2026-12-12 11:45:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c4d9a2e18f05"
down_revision: Union[str, None] = "b3c8f1d92e41"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("broker_connections", sa.Column("connection_mode", sa.String(length=24), nullable=False, server_default="INDIVIDUAL"))
    op.add_column("broker_connections", sa.Column("account_name", sa.String(length=120), nullable=False, server_default=""))
    op.add_column("broker_connections", sa.Column("authorized_segments_json", sa.JSON(), nullable=False, server_default="[]"))
    op.add_column("broker_connections", sa.Column("synced_snapshot_json", sa.JSON(), nullable=False, server_default="{}"))


def downgrade() -> None:
    op.drop_column("broker_connections", "synced_snapshot_json")
    op.drop_column("broker_connections", "authorized_segments_json")
    op.drop_column("broker_connections", "account_name")
    op.drop_column("broker_connections", "connection_mode")
