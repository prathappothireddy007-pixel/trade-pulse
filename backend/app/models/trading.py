from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, Numeric, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class PaperAccount(Base):
    __tablename__ = "paper_trading_accounts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    starting_balance: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("1000000.0000"))
    available_balance: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("1000000.0000"))
    used_margin: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0.0000"))
    realized_pnl: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0.0000"))
    total_charges: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0.0000"))
    slippage_bps: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False, default=Decimal("5.00"))
    brokerage_per_order: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("20.00"))
    reset_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class RiskConfig(Base):
    __tablename__ = "risk_configurations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    is_configured_for_live: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    automation_paused: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    new_entries_disabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    allow_uncovered_short_options: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    stop_loss_type: Mapped[str] = mapped_column(String(24), nullable=False, default="PERCENTAGE")  # FIXED | PERCENTAGE | ATR
    stop_loss_value: Mapped[Decimal] = mapped_column(Numeric(10, 4), nullable=False, default=Decimal("15.0000"))
    target_value: Mapped[Decimal] = mapped_column(Numeric(10, 4), nullable=False, default=Decimal("30.0000"))
    trailing_sl_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    trailing_sl_pct: Mapped[Decimal] = mapped_column(Numeric(8, 4), nullable=False, default=Decimal("10.0000"))

    max_daily_loss: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("25000.0000"))
    max_capital_exposure: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("500000.0000"))
    max_loss_per_trade: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("10000.0000"))
    max_position_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=1500)
    max_simultaneous_positions: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    max_daily_trades: Mapped[int] = mapped_column(Integer, nullable=False, default=20)
    max_orders_per_minute: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    consecutive_loss_limit: Mapped[int] = mapped_column(Integer, nullable=False, default=4)
    cooldown_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=15)
    min_account_balance: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("50000.0000"))
    max_slippage_pct: Mapped[Decimal] = mapped_column(Numeric(8, 4), nullable=False, default=Decimal("1.5000"))
    min_option_volume: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    min_option_oi: Mapped[int] = mapped_column(Integer, nullable=False, default=500)
    max_bid_ask_spread_pct: Mapped[Decimal] = mapped_column(Numeric(8, 4), nullable=False, default=Decimal("2.5000"))
    max_data_age_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    block_expiry_day_new_entries: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    allowed_start_time: Mapped[str] = mapped_column(String(8), nullable=False, default="09:20")
    allowed_end_time: Mapped[str] = mapped_column(String(8), nullable=False, default="15:15")
    allowed_instruments_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    allowed_strategies_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    prefer_broker_hosted_sl: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    live_reconciliation_ok: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    cooldown_until: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Order(Base):
    __tablename__ = "orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    client_order_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    broker_order_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    strategy_id: Mapped[Optional[int]] = mapped_column(ForeignKey("strategies.id", ondelete="SET NULL"), nullable=True)
    signal_id: Mapped[Optional[int]] = mapped_column(ForeignKey("trading_signals.id", ondelete="SET NULL"), nullable=True)
    execution_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="PAPER", index=True)  # PAPER | LIVE
    broker_name: Mapped[str] = mapped_column(String(32), nullable=False, default="SIMULATED")
    trading_symbol: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    exchange: Mapped[str] = mapped_column(String(16), nullable=False, default="NFO")
    transaction_type: Mapped[str] = mapped_column(String(8), nullable=False)  # BUY | SELL
    intent: Mapped[str] = mapped_column(String(24), nullable=False, default="OPEN_LONG")  # OPEN_LONG | CLOSE_LONG | OPEN_SHORT | CLOSE_SHORT
    order_type: Mapped[str] = mapped_column(String(16), nullable=False, default="MARKET")  # MARKET | LIMIT | SL | SL-M
    product: Mapped[str] = mapped_column(String(16), nullable=False, default="MIS")  # MIS | NRML | CNC
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    filled_quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False, default=Decimal("0"))
    trigger_price: Mapped[Optional[Decimal]] = mapped_column(Numeric(16, 4), nullable=True)
    average_fill_price: Mapped[Optional[Decimal]] = mapped_column(Numeric(16, 4), nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="CREATED", index=True)
    rejection_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    exchange_order_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    algo_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    margin_required: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    broker_charges: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False, default=Decimal("0"))
    reason: Mapped[str] = mapped_column(Text, nullable=False, default="Manual order")
    is_simulated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Execution(Base):
    __tablename__ = "executions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    execution_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="PAPER")
    trading_symbol: Mapped[str] = mapped_column(String(80), nullable=False)
    transaction_type: Mapped[str] = mapped_column(String(8), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    fill_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    slippage_amount: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False, default=Decimal("0"))
    charges: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False, default=Decimal("0"))
    is_simulated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    executed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Position(Base):
    __tablename__ = "positions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    strategy_id: Mapped[Optional[int]] = mapped_column(ForeignKey("strategies.id", ondelete="SET NULL"), nullable=True)
    strategy_name: Mapped[str] = mapped_column(String(120), nullable=False, default="Manual")
    strategy_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    execution_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="PAPER", index=True)
    trading_symbol: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    underlying_symbol: Mapped[str] = mapped_column(String(64), nullable=False)
    exchange: Mapped[str] = mapped_column(String(16), nullable=False, default="NFO")
    contract_type: Mapped[str] = mapped_column(String(16), nullable=False, default="CE")  # CE | PE | EQ | FUT
    side: Mapped[str] = mapped_column(String(8), nullable=False, default="LONG")  # LONG | SHORT
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    entry_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    current_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    exit_price: Mapped[Optional[Decimal]] = mapped_column(Numeric(16, 4), nullable=True)
    stop_loss: Mapped[Optional[Decimal]] = mapped_column(Numeric(16, 4), nullable=True)
    target_price: Mapped[Optional[Decimal]] = mapped_column(Numeric(16, 4), nullable=True)
    trailing_sl_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    trailing_sl_pct: Mapped[Decimal] = mapped_column(Numeric(8, 4), nullable=False, default=Decimal("0"))
    highest_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False, default=Decimal("0"))
    lowest_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False, default=Decimal("0"))
    realized_pnl: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    unrealized_pnl: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    charges: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False, default=Decimal("0"))
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="OPEN", index=True)  # OPEN | CLOSING | CLOSED
    sl_order_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    target_order_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    protection_mode: Mapped[str] = mapped_column(String(24), nullable=False, default="BACKEND_MONITORED")  # BROKER_HOSTED | BACKEND_MONITORED
    entry_reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    exit_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    risk_snapshot_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    is_simulated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    closed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class Holding(Base):
    __tablename__ = "holdings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    execution_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="PAPER")
    trading_symbol: Mapped[str] = mapped_column(String(80), nullable=False)
    exchange: Mapped[str] = mapped_column(String(16), nullable=False, default="NSE")
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    average_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    last_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    is_simulated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
