from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, Numeric, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class IndicatorPreset(Base):
    __tablename__ = "indicators"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    indicator_type: Mapped[str] = mapped_column(String(32), nullable=False)
    params_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    color: Mapped[str] = mapped_column(String(24), nullable=False, default="#3B82F6")
    is_overlay: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Strategy(Base):
    __tablename__ = "strategies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    template_key: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    is_template: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    exchange: Mapped[str] = mapped_column(String(16), nullable=False, default="NSE")
    underlying_symbol: Mapped[str] = mapped_column(String(64), nullable=False, default="NIFTY 50")
    timeframe: Mapped[str] = mapped_column(String(16), nullable=False, default="5m")
    trade_direction: Mapped[str] = mapped_column(String(24), nullable=False, default="BOTH")  # BUY_CE | BUY_PE | BOTH | LONG_EQ
    evaluate_intrabar: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    active_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    versions: Mapped[list["StrategyVersion"]] = relationship(back_populates="strategy", cascade="all, delete-orphan", order_by="StrategyVersion.version_number.desc()")
    conditions: Mapped[list["StrategyCondition"]] = relationship(back_populates="strategy", cascade="all, delete-orphan")


class StrategyVersion(Base):
    __tablename__ = "strategy_versions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    strategy_id: Mapped[int] = mapped_column(ForeignKey("strategies.id", ondelete="CASCADE"), nullable=False, index=True)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    config_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    change_note: Mapped[str] = mapped_column(String(240), nullable=False, default="Initial version")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    strategy: Mapped["Strategy"] = relationship(back_populates="versions")


class StrategyCondition(Base):
    __tablename__ = "strategy_conditions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    strategy_id: Mapped[int] = mapped_column(ForeignKey("strategies.id", ondelete="CASCADE"), nullable=False, index=True)
    group_type: Mapped[str] = mapped_column(String(16), nullable=False, default="ENTRY")  # ENTRY | EXIT
    logic_operator: Mapped[str] = mapped_column(String(8), nullable=False, default="AND")  # AND | OR
    left_operand_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    operator: Mapped[str] = mapped_column(String(32), nullable=False)  # gt, lt, eq, crosses_above, crosses_below, increasing, decreasing, within_range
    right_operand_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    strategy: Mapped["Strategy"] = relationship(back_populates="conditions")


class TradingSignal(Base):
    __tablename__ = "trading_signals"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    strategy_id: Mapped[Optional[int]] = mapped_column(ForeignKey("strategies.id", ondelete="SET NULL"), nullable=True)
    strategy_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    trading_symbol: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    underlying_symbol: Mapped[str] = mapped_column(String(64), nullable=False)
    timeframe: Mapped[str] = mapped_column(String(16), nullable=False, default="5m")
    candle_start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(24), nullable=False)  # BUY_CE | BUY_PE | SELL_CE | SELL_PE | EXIT | BUY | SELL
    signal_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    indicators_snapshot_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="GENERATED")  # GENERATED | EXECUTED | BLOCKED | EXPIRED
    block_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    execution_mode: Mapped[str] = mapped_column(String(24), nullable=False, default="PAPER")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
