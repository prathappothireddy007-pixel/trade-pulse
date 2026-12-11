from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    Boolean, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, UniqueConstraint, func
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class Instrument(Base):
    __tablename__ = "instruments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    symbol: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    trading_symbol: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    exchange: Mapped[str] = mapped_column(String(16), nullable=False, index=True)  # NSE, BSE, NFO, BFO
    segment: Mapped[str] = mapped_column(String(24), nullable=False, index=True)  # INDEX, EQ, OPTIDX, OPTSTK, FUTIDX
    underlying_symbol: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    instrument_type: Mapped[str] = mapped_column(String(16), nullable=False)  # INDEX, EQ, CE, PE, FUT
    expiry_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True, index=True)
    strike_price: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)
    lot_size: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    tick_size: Mapped[Decimal] = mapped_column(Numeric(10, 4), nullable=False, default=Decimal("0.05"))
    strike_interval: Mapped[Optional[Decimal]] = mapped_column(Numeric(10, 2), nullable=True)
    sector: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    market_cap_cr: Mapped[Optional[Decimal]] = mapped_column(Numeric(16, 2), nullable=True)
    is_fo_eligible: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    source: Mapped[str] = mapped_column(String(48), nullable=False, default="INSTRUMENT_MASTER")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class MarketTick(Base):
    __tablename__ = "market_data"
    __table_args__ = (
        Index("ix_market_data_symbol_ts", "trading_symbol", "timestamp"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    trading_symbol: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    exchange: Mapped[str] = mapped_column(String(16), nullable=False)
    ltp: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    open_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    high_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    low_price: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    prev_close: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    volume: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    open_interest: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    oi_change: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    bid_price: Mapped[Optional[Decimal]] = mapped_column(Numeric(16, 4), nullable=True)
    ask_price: Mapped[Optional[Decimal]] = mapped_column(Numeric(16, 4), nullable=True)
    bid_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    ask_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    provider: Mapped[str] = mapped_column(String(48), nullable=False, default="HISTORICAL_REPLAY")
    is_simulated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)


class Candle(Base):
    __tablename__ = "candlesticks"
    __table_args__ = (
        UniqueConstraint("trading_symbol", "interval", "start_time", name="uq_candle_symbol_interval_start"),
        Index("ix_candlesticks_lookup", "trading_symbol", "interval", "start_time"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    trading_symbol: Mapped[str] = mapped_column(String(80), nullable=False)
    interval: Mapped[str] = mapped_column(String(16), nullable=False, default="5m")
    start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    open: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    high: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    low: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    close: Mapped[Decimal] = mapped_column(Numeric(16, 4), nullable=False)
    volume: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    source: Mapped[str] = mapped_column(String(48), nullable=False, default="HISTORICAL_REPLAY")


class Watchlist(Base):
    __tablename__ = "watchlists"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    items: Mapped[list["WatchlistItem"]] = relationship(back_populates="watchlist", cascade="all, delete-orphan", order_by="WatchlistItem.sort_order")


class WatchlistItem(Base):
    __tablename__ = "watchlist_items"
    __table_args__ = (
        UniqueConstraint("watchlist_id", "trading_symbol", name="uq_watchlist_symbol"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    watchlist_id: Mapped[int] = mapped_column(ForeignKey("watchlists.id", ondelete="CASCADE"), nullable=False)
    trading_symbol: Mapped[str] = mapped_column(String(80), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_favorite: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    watchlist: Mapped["Watchlist"] = relationship(back_populates="items")
