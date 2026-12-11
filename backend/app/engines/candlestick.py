from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional

from sqlalchemy.orm import Session

from app.core.market_hours import IST, INTERVAL_MINUTES_MAP, align_candle_window, to_ist
from app.models.market import Candle


@dataclass
class FormingCandle:
    trading_symbol: str
    interval: str
    start_time: datetime
    end_time: datetime
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int
    last_tick_time: datetime
    last_total_volume: Optional[int] = None
    source: str = "HISTORICAL_REPLAY"
    seen_tick_keys: set[tuple[str, str, str]] = field(default_factory=set)

    def to_dict(self, is_completed: bool = False) -> dict:
        return {
            "trading_symbol": self.trading_symbol,
            "interval": self.interval,
            "start_time": self.start_time.isoformat(),
            "end_time": self.end_time.isoformat(),
            "time": int(self.start_time.timestamp()),
            "open": float(self.open),
            "high": float(self.high),
            "low": float(self.low),
            "close": float(self.close),
            "volume": int(self.volume),
            "is_completed": is_completed,
            "source": self.source,
        }


class CandlestickEngine:
    """
    Aggregates incoming market ticks into exchange-session-aligned candles (default 5m in IST).
    Prevents duplicate ticks, out-of-order data corruption, and repeated signals on the same bar.
    """

    def __init__(self) -> None:
        self._forming: dict[tuple[str, str], FormingCandle] = {}
        self._last_closed_end: dict[tuple[str, str], datetime] = {}

    def process_tick(
        self,
        trading_symbol: str,
        price: Decimal,
        tick_time: datetime,
        tick_volume: int = 0,
        interval: str = "5m",
        source: str = "HISTORICAL_REPLAY",
        db: Optional[Session] = None,
    ) -> tuple[Optional[FormingCandle], Optional[dict]]:
        """
        Process a tick for (trading_symbol, interval).
        Returns (forming_candle, closed_candle_dict_if_any).
        """
        ist_ts = to_ist(tick_time)
        key = (trading_symbol, interval)
        tick_key = (ist_ts.isoformat(), str(price), str(tick_volume))

        start_time, end_time = align_candle_window(ist_ts, interval)

        # Reject out-of-order tick belonging to an already closed window
        last_closed = self._last_closed_end.get(key)
        if last_closed is not None and start_time < last_closed:
            return self._forming.get(key), None

        current = self._forming.get(key)
        closed_candle: Optional[dict] = None

        if current is not None:
            if tick_key in current.seen_tick_keys:
                # Duplicate tick: ignore safely
                return current, None
            if ist_ts < current.last_tick_time and start_time == current.start_time:
                # Out-of-order inside same candle: still update H/L safely without moving close backward
                current.seen_tick_keys.add(tick_key)
                current.high = max(current.high, price)
                current.low = min(current.low, price)
                current.volume += max(0, tick_volume)
                return current, None

        if current is None:
            current = FormingCandle(
                trading_symbol=trading_symbol,
                interval=interval,
                start_time=start_time,
                end_time=end_time,
                open=price,
                high=price,
                low=price,
                close=price,
                volume=max(0, tick_volume),
                last_tick_time=ist_ts,
                source=source,
                seen_tick_keys={tick_key},
            )
            self._forming[key] = current
            return current, None

        if start_time > current.start_time:
            # Previous candle just completed!
            closed_candle = current.to_dict(is_completed=True)
            self._last_closed_end[key] = current.end_time
            if db is not None:
                self.upsert_candle(db, closed_candle)

            # Start new forming candle
            current = FormingCandle(
                trading_symbol=trading_symbol,
                interval=interval,
                start_time=start_time,
                end_time=end_time,
                open=price,
                high=price,
                low=price,
                close=price,
                volume=max(0, tick_volume),
                last_tick_time=ist_ts,
                source=source,
                seen_tick_keys={tick_key},
            )
            self._forming[key] = current
            return current, closed_candle

        # Same window: update OHLCV
        current.seen_tick_keys.add(tick_key)
        current.high = max(current.high, price)
        current.low = min(current.low, price)
        current.close = price
        current.volume += max(0, tick_volume)
        current.last_tick_time = ist_ts
        return current, None

    def get_forming_candle(self, trading_symbol: str, interval: str = "5m") -> Optional[dict]:
        c = self._forming.get((trading_symbol, interval))
        return c.to_dict(is_completed=False) if c else None

    def upsert_candle(self, db: Session, candle_data: dict) -> Candle:
        start_dt = (
            datetime.fromisoformat(candle_data["start_time"])
            if isinstance(candle_data["start_time"], str)
            else candle_data["start_time"]
        )
        end_dt = (
            datetime.fromisoformat(candle_data["end_time"])
            if isinstance(candle_data["end_time"], str)
            else candle_data["end_time"]
        )
        existing = (
            db.query(Candle)
            .filter(
                Candle.trading_symbol == candle_data["trading_symbol"],
                Candle.interval == candle_data["interval"],
                Candle.start_time == start_dt,
            )
            .first()
        )
        if existing:
            existing.high = max(existing.high, Decimal(str(candle_data["high"])))
            existing.low = min(existing.low, Decimal(str(candle_data["low"])))
            existing.close = Decimal(str(candle_data["close"]))
            existing.volume = max(existing.volume, int(candle_data.get("volume", 0)))
            existing.is_completed = bool(candle_data.get("is_completed", True))
            db.flush()
            return existing

        row = Candle(
            trading_symbol=candle_data["trading_symbol"],
            interval=candle_data["interval"],
            start_time=start_dt,
            end_time=end_dt,
            open=Decimal(str(candle_data["open"])),
            high=Decimal(str(candle_data["high"])),
            low=Decimal(str(candle_data["low"])),
            close=Decimal(str(candle_data["close"])),
            volume=int(candle_data.get("volume", 0)),
            is_completed=bool(candle_data.get("is_completed", True)),
            source=candle_data.get("source", "HISTORICAL_REPLAY"),
        )
        db.add(row)
        db.flush()
        return row


def aggregate_candles(candles: list[dict], target_interval: str) -> list[dict]:
    """Aggregate base candles (e.g. 5m or 1m) into a larger target interval."""
    if not candles or target_interval not in INTERVAL_MINUTES_MAP:
        return candles

    buckets: dict[datetime, dict] = {}
    for c in candles:
        st = c["start_time"]
        dt = datetime.fromisoformat(st) if isinstance(st, str) else st
        w_start, w_end = align_candle_window(dt, target_interval)
        if w_start not in buckets:
            buckets[w_start] = {
                "trading_symbol": c["trading_symbol"],
                "interval": target_interval,
                "start_time": w_start.isoformat(),
                "end_time": w_end.isoformat(),
                "time": int(w_start.timestamp()),
                "open": float(c["open"]),
                "high": float(c["high"]),
                "low": float(c["low"]),
                "close": float(c["close"]),
                "volume": int(c.get("volume", 0)),
                "is_completed": bool(c.get("is_completed", True)),
                "source": c.get("source", "HISTORICAL_REPLAY"),
            }
        else:
            b = buckets[w_start]
            b["high"] = max(b["high"], float(c["high"]))
            b["low"] = min(b["low"], float(c["low"]))
            b["close"] = float(c["close"])
            b["volume"] += int(c.get("volume", 0))
            b["is_completed"] = b["is_completed"] and bool(c.get("is_completed", True))

    return [buckets[k] for k in sorted(buckets.keys())]


def to_heikin_ashi(candles: list[dict]) -> list[dict]:
    """Convert standard OHLCV candles to Heikin-Ashi candles."""
    if not candles:
        return []
    ha_list: list[dict] = []
    prev_ha_open: Optional[float] = None
    prev_ha_close: Optional[float] = None

    for c in candles:
        o = float(c["open"])
        h = float(c["high"])
        l = float(c["low"])
        cl = float(c["close"])
        ha_close = (o + h + l + cl) / 4.0
        ha_open = (o + cl) / 2.0 if prev_ha_open is None else (prev_ha_open + prev_ha_close) / 2.0
        ha_high = max(h, ha_open, ha_close)
        ha_low = min(l, ha_open, ha_close)

        ha_item = dict(c)
        ha_item["open"] = round(ha_open, 4)
        ha_item["high"] = round(ha_high, 4)
        ha_item["low"] = round(ha_low, 4)
        ha_item["close"] = round(ha_close, 4)
        ha_list.append(ha_item)
        prev_ha_open = ha_open
        prev_ha_close = ha_close
    return ha_list


candlestick_engine = CandlestickEngine()
