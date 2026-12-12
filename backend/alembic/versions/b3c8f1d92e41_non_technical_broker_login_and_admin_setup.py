"""non_technical_broker_login_and_admin_setup

Revision ID: b3c8f1d92e41
Revises: a1170bdb6cab
Create Date: 2026-12-12 11:15:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b3c8f1d92e41"
down_revision: Union[str, None] = "a1170bdb6cab"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "broker_app_configs",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("broker_name", sa.String(length=48), nullable=False),
        sa.Column("display_name", sa.String(length=80), nullable=False),
        sa.Column("encrypted_app_credentials", sa.Text(), nullable=False, server_default=""),
        sa.Column("api_key_masked", sa.String(length=80), nullable=False, server_default=""),
        sa.Column("redirect_uri", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("sandbox_mode", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("static_ip_address", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("static_ip_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("algo_id", sa.String(length=64), nullable=False, server_default="99999"),
        sa.Column("sebi_compliance_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("docs_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("credentials_validated", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("auth_flow_configured", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("safe_test_passed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_enabled_for_traders", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("readiness_status", sa.String(length=32), nullable=False, server_default="NOT_CONFIGURED"),
        sa.Column("readiness_report_json", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("configured_by_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("last_tested_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("broker_name"),
    )
    op.create_index(op.f("ix_broker_app_configs_broker_name"), "broker_app_configs", ["broker_name"], unique=True)

    op.create_table(
        "platform_settings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("key", sa.String(length=80), nullable=False),
        sa.Column("value_json", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("updated_by_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("key"),
    )
    op.create_index(op.f("ix_platform_settings_key"), "platform_settings", ["key"], unique=True)

    op.create_table(
        "broker_oauth_handoffs",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("code_hash", sa.String(length=128), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("broker_name", sa.String(length=48), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code_hash"),
    )
    op.create_index(op.f("ix_broker_oauth_handoffs_code_hash"), "broker_oauth_handoffs", ["code_hash"], unique=True)
    op.create_index(op.f("ix_broker_oauth_handoffs_user_id"), "broker_oauth_handoffs", ["user_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_broker_oauth_handoffs_user_id"), table_name="broker_oauth_handoffs")
    op.drop_index(op.f("ix_broker_oauth_handoffs_code_hash"), table_name="broker_oauth_handoffs")
    op.drop_table("broker_oauth_handoffs")
    op.drop_index(op.f("ix_platform_settings_key"), table_name="platform_settings")
    op.drop_table("platform_settings")
    op.drop_index(op.f("ix_broker_app_configs_broker_name"), table_name="broker_app_configs")
    op.drop_table("broker_app_configs")
