from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, Numeric, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class BrokerConnection(Base):
    __tablename__ = "broker_connections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    broker_name: Mapped[str] = mapped_column(String(48), nullable=False)  # SIMULATED | ZERODHA_KITE | ANGEL_ONE | UPSTOX | DHAN | FYERS | GROWW
    display_name: Mapped[str] = mapped_column(String(80), nullable=False)
    connection_mode: Mapped[str] = mapped_column(String(24), nullable=False, default="INDIVIDUAL")  # PLATFORM_OAUTH | INDIVIDUAL
    account_name: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    client_id: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    encrypted_credentials: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="DISABLED")  # CONNECTED | DISABLED | EXPIRED | ERROR
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    sebi_compliance_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    static_ip_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    static_ip_address: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    algo_id: Mapped[str] = mapped_column(String(64), nullable=False, default="99999")
    sandbox_mode: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    token_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    permissions_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    authorized_segments_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    account_funds_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    synced_snapshot_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    last_reconciled_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    api_rate_limit_per_sec: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    last_verified_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class BacktestResult(Base):
    __tablename__ = "backtest_results"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    strategy_id: Mapped[Optional[int]] = mapped_column(ForeignKey("strategies.id", ondelete="SET NULL"), nullable=True)
    strategy_name: Mapped[str] = mapped_column(String(120), nullable=False)
    trading_symbol: Mapped[str] = mapped_column(String(80), nullable=False)
    interval: Mapped[str] = mapped_column(String(16), nullable=False, default="5m")
    start_date: Mapped[str] = mapped_column(String(32), nullable=False)
    end_date: Mapped[str] = mapped_column(String(32), nullable=False)
    starting_capital: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    ending_capital: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    net_pnl: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    return_pct: Mapped[Decimal] = mapped_column(Numeric(10, 4), nullable=False)
    total_trades: Mapped[int] = mapped_column(Integer, nullable=False)
    winning_trades: Mapped[int] = mapped_column(Integer, nullable=False)
    losing_trades: Mapped[int] = mapped_column(Integer, nullable=False)
    win_rate: Mapped[Decimal] = mapped_column(Numeric(8, 4), nullable=False)
    profit_factor: Mapped[Decimal] = mapped_column(Numeric(10, 4), nullable=False)
    max_drawdown_pct: Mapped[Decimal] = mapped_column(Numeric(10, 4), nullable=False)
    metrics_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Alert(Base):
    __tablename__ = "alerts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(32), nullable=False, index=True)  # SIGNAL | ORDER | RISK | SYSTEM | PRICE_ALERT
    severity: Mapped[str] = mapped_column(String(16), nullable=False, default="INFO")  # INFO | WARNING | CRITICAL | SUCCESS
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    trading_symbol: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    execution_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="PAPER")
    metadata_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    dedup_key: Mapped[Optional[str]] = mapped_column(String(120), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PriceAlertRule(Base):
    __tablename__ = "price_alert_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    trading_symbol: Mapped[str] = mapped_column(String(80), nullable=False)
    condition: Mapped[str] = mapped_column(String(16), nullable=False)  # ABOVE | BELOW
    target_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    triggered_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class TradingJournal(Base):
    __tablename__ = "trading_journal"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    position_id: Mapped[Optional[int]] = mapped_column(ForeignKey("positions.id", ondelete="SET NULL"), nullable=True)
    trade_date: Mapped[str] = mapped_column(String(32), nullable=False)
    trading_symbol: Mapped[str] = mapped_column(String(80), nullable=False)
    strategy_name: Mapped[str] = mapped_column(String(120), nullable=False, default="Manual")
    execution_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="PAPER")
    entry_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    exit_price: Mapped[Optional[Decimal]] = mapped_column(Numeric(16, 4), nullable=True)
    pnl: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    entry_reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    exit_reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    risk_settings_summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    user_comments: Mapped[str] = mapped_column(Text, nullable=False, default="")
    mistakes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    lessons_learned: Mapped[str] = mapped_column(Text, nullable=False, default="")
    tags_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    resource: Mapped[str] = mapped_column(String(80), nullable=False)
    details_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    ip_address: Mapped[str] = mapped_column(String(64), nullable=False, default="127.0.0.1")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SystemEvent(Base):
    __tablename__ = "system_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    service_name: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False)  # HEALTHY | DEGRADED | OFFLINE
    message: Mapped[str] = mapped_column(Text, nullable=False)
    details_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class BrokerAppConfig(Base):
    """One-time Administrator registration and readiness state for each supported broker API."""

    __tablename__ = "broker_app_configs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    broker_name: Mapped[str] = mapped_column(String(48), unique=True, nullable=False, index=True)
    display_name: Mapped[str] = mapped_column(String(80), nullable=False)
    encrypted_app_credentials: Mapped[str] = mapped_column(Text, nullable=False, default="")
    api_key_masked: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    redirect_uri: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    sandbox_mode: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    static_ip_address: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    static_ip_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    algo_id: Mapped[str] = mapped_column(String(64), nullable=False, default="99999")
    sebi_compliance_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    docs_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    credentials_validated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    auth_flow_configured: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    safe_test_passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_enabled_for_traders: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    readiness_status: Mapped[str] = mapped_column(String(32), nullable=False, default="NOT_CONFIGURED")
    readiness_report_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    configured_by_user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    last_tested_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class PlatformSetting(Base):
    """Administrator-managed market data and platform runtime settings."""

    __tablename__ = "platform_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    key: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    value_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    updated_by_user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class BrokerOAuthHandoff(Base):
    """Single-use short-lived token used to hand off a verified broker OAuth login to the dashboard."""

    __tablename__ = "broker_oauth_handoffs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    broker_name: Mapped[str] = mapped_column(String(48), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
