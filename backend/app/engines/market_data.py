from datetime import datetime, time, timedelta
import math
from decimal import Decimal
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.market_hours import IST, INTERVAL_MINUTES_MAP, get_market_status, now_ist, to_ist
from app.engines.candlestick import aggregate_candles, candlestick_engine
from app.models.market import Candle, Instrument, MarketTick

settings = get_settings()


class MarketDataEngine:
    """
    Market data engine with strict source labeling, freshness tracking, and exchange-session freeze.
    Uses Historical Replay / Simulated Feed when live broker credentials are not connected.
    Never labels simulated prices as live exchange data.
    """

    def __init__(self) -> None:
        self._latest_quotes: dict[str, dict] = {}
        self._replay_step: int = 0
        self._feed_paused: bool = False
        self._simulate_interruption: bool = False
        self._provider_name: str = "HISTORICAL_REPLAY"
        self._last_tick_ist: Optional[datetime] = None

    def set_interruption(self, interrupted: bool) -> None:
        self._simulate_interruption = interrupted

    def set_feed_paused(self, paused: bool) -> None:
        self._feed_paused = paused

    def is_interrupted(self) -> bool:
        return self._simulate_interruption

    @property
    def last_tick_ist(self) -> Optional[str]:
        return self._last_tick_ist.isoformat() if self._last_tick_ist else None

    def is_replay_active(self, dt: Optional[datetime] = None) -> bool:
        if self._simulate_interruption or self._feed_paused:
            return False
        m = get_market_status(dt)
        return m.is_open_for_trading or m.status == "PRE_OPEN"

    def get_data_freshness(self, symbol: str, max_age_seconds: int = 30) -> dict:
        if self._simulate_interruption:
            return {
                "status": "DISCONNECTED",
                "is_fresh": False,
                "age_seconds": 9999,
                "provider": self._provider_name,
                "is_simulated": True,
                "reason": "Market data feed interrupted or disconnected.",
            }
        q = self._latest_quotes.get(symbol)
        if not q:
            return {
                "status": "NO_DATA",
                "is_fresh": False,
                "age_seconds": 9999,
                "provider": self._provider_name,
                "is_simulated": True,
                "reason": "No market ticks received yet for this instrument.",
            }
        mkt = get_market_status()
        if not mkt.is_open_for_trading and mkt.status != "PRE_OPEN":
            return {
                "status": "SESSION_FROZEN",
                "is_fresh": True,
                "age_seconds": 0,
                "provider": q.get("provider", self._provider_name),
                "is_simulated": q.get("is_simulated", True),
                "reason": None,
            }
        ts = datetime.fromisoformat(q["timestamp"])
        age = max(0, int((now_ist() - to_ist(ts)).total_seconds()))
        is_fresh = age <= max_age_seconds
        return {
            "status": "FRESH" if is_fresh else "STALE",
            "is_fresh": is_fresh,
            "age_seconds": age,
            "provider": q.get("provider", self._provider_name),
            "is_simulated": q.get("is_simulated", True),
            "reason": None if is_fresh else f"Market data is stale ({age}s old > {max_age_seconds}s limit).",
        }

    def _latest_ticks_map(self, db: Session) -> dict[str, MarketTick]:
        subq = db.query(func.max(MarketTick.id).label("max_id")).group_by(MarketTick.trading_symbol).subquery()
        rows = db.query(MarketTick).join(subq, MarketTick.id == subq.c.max_id).all()
        return {row.trading_symbol: row for row in rows}

    def load_initial_quotes_from_db(self, db: Session) -> None:
        instruments = db.query(Instrument).filter(Instrument.is_active == True).all()
        latest_by_sym = self._latest_ticks_map(db)
        now = now_ist()
        frozen = not self.is_replay_active(now)
        saw_real_feed = False
        for inst in instruments:
            latest_tick = latest_by_sym.get(inst.trading_symbol)
            if latest_tick:
                ltp = float(latest_tick.ltp)
                prev_close = float(latest_tick.prev_close)
                change = ltp - prev_close
                pct = (change / prev_close * 100.0) if prev_close else 0.0
                ts_val = to_ist(latest_tick.timestamp)
                prov = latest_tick.provider or "HISTORICAL_REPLAY"
                is_sim = bool(latest_tick.is_simulated)
                if not is_sim and inst.instrument_type in ("INDEX", "EQ"):
                    saw_real_feed = True
                self._latest_quotes[inst.trading_symbol] = {
                    "trading_symbol": inst.trading_symbol,
                    "symbol": inst.symbol,
                    "name": inst.name,
                    "exchange": inst.exchange,
                    "segment": inst.segment,
                    "instrument_type": inst.instrument_type,
                    "ltp": round(ltp, 2),
                    "change": round(change, 2),
                    "change_pct": round(pct, 2),
                    "open": float(latest_tick.open_price),
                    "high": float(latest_tick.high_price),
                    "low": float(latest_tick.low_price),
                    "prev_close": prev_close,
                    "volume": latest_tick.volume,
                    "open_interest": latest_tick.open_interest,
                    "oi_change": latest_tick.oi_change,
                    "bid_price": float(latest_tick.bid_price or round(ltp * 0.9995, 2)),
                    "ask_price": float(latest_tick.ask_price or round(ltp * 1.0005, 2)),
                    "bid_qty": latest_tick.bid_qty or inst.lot_size * 5,
                    "ask_qty": latest_tick.ask_qty or inst.lot_size * 5,
                    "trend": "BULLISH" if pct > 0.25 else ("BEARISH" if pct < -0.25 else "SIDEWAYS"),
                    "timestamp": ts_val.isoformat(),
                    "provider": prov,
                    "is_simulated": is_sim,
                    "freshness": ("SYNCED_CLOSE" if not is_sim else "FROZEN") if frozen else "FRESH",
                    "session_frozen": frozen,
                }
        if saw_real_feed:
            self._provider_name = "YAHOO_FINANCE"
        if self._last_tick_ist is None and self._latest_quotes:
            self._last_tick_ist = now

    def _freeze_quotes_for_closed_session(self) -> None:
        for q in self._latest_quotes.values():
            q["session_frozen"] = True
            q["freshness"] = "FROZEN"

    def step_replay_ticks(self, db: Session, now_override: Optional[datetime] = None) -> list[tuple[dict, Optional[dict]]]:
        """
        Advance deterministic replay wave across active underlying & option instruments
        ONLY during open exchange sessions (or pre-open 09:00-09:08 IST without writing candles).
        When the market is closed, generates zero ticks and marks quotes session_frozen=True.
        """
        if self._simulate_interruption or self._feed_paused:
            return []

        if not self._latest_quotes:
            self.load_initial_quotes_from_db(db)

        now = to_ist(now_override or now_ist())
        mkt = get_market_status(now)

        if not mkt.is_open_for_trading and mkt.status != "PRE_OPEN":
            self._freeze_quotes_for_closed_session()
            return []

        # Treat 09:00-09:08 pre-open order collection as ticking without writing candles
        is_pre_open_tick = mkt.status == "PRE_OPEN" and now.time() < time(9, 8)
        write_candles = mkt.is_open_for_trading

        self._replay_step += 1
        self._last_tick_ist = now
        updates: list[tuple[dict, Optional[dict]]] = []

        base_instruments = db.query(Instrument).filter(
            Instrument.is_active == True,
            Instrument.instrument_type.in_(["INDEX", "EQ"]),
        ).all()

        # Fetch latest snapshot row per symbol in one query so cross-Lambda/mobile & web stay synced
        latest_ticks_by_sym = self._latest_ticks_map(db)

        for idx, inst in enumerate(base_instruments):
            q = self._latest_quotes.get(inst.trading_symbol)
            if not q:
                continue
            prev_ltp = q["ltp"]
            phase = self._replay_step * 0.22 + idx * 0.9
            delta_pct = 0.0008 * math.sin(phase) + 0.0004 * math.cos(phase * 0.53)
            new_ltp = max(1.0, round(prev_ltp * (1.0 + delta_pct), 2))
            tick_vol = 0 if is_pre_open_tick else int(max(50, 400 + 250 * abs(math.sin(phase * 1.7))))
            q["ltp"] = new_ltp
            q["high"] = max(q["high"], new_ltp)
            q["low"] = min(q["low"], new_ltp)
            q["volume"] += tick_vol
            change = new_ltp - q["prev_close"]
            pct = (change / q["prev_close"] * 100.0) if q["prev_close"] else 0.0
            q["change"] = round(change, 2)
            q["change_pct"] = round(pct, 2)
            q["bid_price"] = round(new_ltp - float(inst.tick_size), 2)
            q["ask_price"] = round(new_ltp + float(inst.tick_size), 2)
            q["trend"] = "BULLISH" if pct > 0.25 else ("BEARISH" if pct < -0.25 else "SIDEWAYS")
            q["timestamp"] = now.isoformat()
            q["provider"] = "HISTORICAL_REPLAY"
            q["is_simulated"] = True
            q["freshness"] = "FRESH"
            q["session_frozen"] = False

            closed_bar = None
            if write_candles:
                _, closed_bar = candlestick_engine.process_tick(
                    trading_symbol=inst.trading_symbol,
                    price=Decimal(str(new_ltp)),
                    tick_time=now,
                    tick_volume=tick_vol,
                    interval="5m",
                    source="HISTORICAL_REPLAY",
                    db=db,
                )
            snap = latest_ticks_by_sym.get(inst.trading_symbol)
            if snap:
                snap.ltp = Decimal(str(q["ltp"]))
                snap.high_price = Decimal(str(q["high"]))
                snap.low_price = Decimal(str(q["low"]))
                snap.volume = q["volume"]
                snap.bid_price = Decimal(str(q["bid_price"]))
                snap.ask_price = Decimal(str(q["ask_price"]))
                snap.timestamp = now
            updates.append((dict(q), closed_bar))

        option_instruments = db.query(Instrument).filter(
            Instrument.is_active == True,
            Instrument.instrument_type.in_(["CE", "PE"]),
        ).all()
        for opt in option_instruments:
            q = self._latest_quotes.get(opt.trading_symbol)
            u_q = self._latest_quotes.get(opt.underlying_symbol or "")
            if not q or not u_q:
                continue
            spot = u_q["ltp"]
            strike = float(opt.strike_price or spot)
            intrinsic = max(0.0, spot - strike) if opt.instrument_type == "CE" else max(0.0, strike - spot)
            moneyness = abs(spot - strike) / max(spot, 1.0)
            time_val = max(4.0, (spot * 0.0085) * math.exp(-moneyness * 28.0))
            new_prem = max(0.5, round(intrinsic + time_val, 2))
            tick_vol = 0 if is_pre_open_tick else int(max(opt.lot_size, opt.lot_size * (10 + int(8 * abs(math.sin(self._replay_step * 0.3))))))
            q["ltp"] = new_prem
            q["high"] = max(q["high"], new_prem)
            q["low"] = min(q["low"], new_prem)
            q["volume"] += tick_vol
            change = new_prem - q["prev_close"]
            pct = (change / q["prev_close"] * 100.0) if q["prev_close"] else 0.0
            q["change"] = round(change, 2)
            q["change_pct"] = round(pct, 2)
            spread = max(float(opt.tick_size), round(new_prem * 0.003, 2))
            q["bid_price"] = max(0.05, round(new_prem - spread / 2, 2))
            q["ask_price"] = round(new_prem + spread / 2, 2)
            q["timestamp"] = now.isoformat()
            q["provider"] = "HISTORICAL_REPLAY"
            q["is_simulated"] = True
            q["freshness"] = "FRESH"
            q["session_frozen"] = False

            closed_bar = None
            if write_candles:
                _, closed_bar = candlestick_engine.process_tick(
                    trading_symbol=opt.trading_symbol,
                    price=Decimal(str(new_prem)),
                    tick_time=now,
                    tick_volume=tick_vol,
                    interval="5m",
                    source="HISTORICAL_REPLAY",
                    db=db,
                )
            snap = latest_ticks_by_sym.get(opt.trading_symbol)
            if snap:
                snap.ltp = Decimal(str(q["ltp"]))
                snap.high_price = Decimal(str(q["high"]))
                snap.low_price = Decimal(str(q["low"]))
                snap.volume = q["volume"]
                snap.bid_price = Decimal(str(q["bid_price"]))
                snap.ask_price = Decimal(str(q["ask_price"]))
                snap.timestamp = now
            updates.append((dict(q), closed_bar))

        db.commit()
        return updates

    def get_quote(self, trading_symbol: str) -> Optional[dict]:
        return self._latest_quotes.get(trading_symbol)

    def get_all_quotes(self) -> list[dict]:
        frozen = not self.is_replay_active()
        out = []
        for q in self._latest_quotes.values():
            item = dict(q)
            if frozen:
                item["session_frozen"] = True
                item["freshness"] = "FROZEN"
            out.append(item)
        return out

    def get_candles(
        self,
        db: Session,
        trading_symbol: str,
        interval: str = "5m",
        limit: int = 300,
    ) -> list[dict]:
        rows = (
            db.query(Candle)
            .filter(Candle.trading_symbol == trading_symbol, Candle.interval == interval)
            .order_by(Candle.start_time.asc())
            .all()
        )
        if not rows and interval != "5m":
            base_rows = (
                db.query(Candle)
                .filter(Candle.trading_symbol == trading_symbol, Candle.interval == "5m")
                .order_by(Candle.start_time.asc())
                .all()
            )
            base_list = [
                {
                    "trading_symbol": r.trading_symbol,
                    "interval": r.interval,
                    "start_time": to_ist(r.start_time).isoformat(),
                    "end_time": to_ist(r.end_time).isoformat(),
                    "time": int(to_ist(r.start_time).timestamp()),
                    "open": float(r.open),
                    "high": float(r.high),
                    "low": float(r.low),
                    "close": float(r.close),
                    "volume": r.volume,
                    "is_completed": r.is_completed,
                    "source": r.source,
                }
                for r in base_rows
            ]
            if INTERVAL_MINUTES_MAP.get(interval, 5) < 5 and base_list:
                sub_mins = INTERVAL_MINUTES_MAP[interval]
                sub_bars: list[dict] = []
                steps = 5 // sub_mins if sub_mins == 1 else 2
                for b in base_list[-120:]:
                    st = datetime.fromisoformat(b["start_time"])
                    o, h, l, cl, vol = b["open"], b["high"], b["low"], b["close"], b["volume"]
                    for s in range(steps):
                        frac_s = s / steps
                        frac_e = (s + 1) / steps
                        sub_o = round(o + (cl - o) * frac_s, 2)
                        sub_c = round(o + (cl - o) * frac_e, 2)
                        sub_h = round(max(sub_o, sub_c, h if s == steps // 2 else max(sub_o, sub_c)), 2)
                        sub_l = round(min(sub_o, sub_c, l if s == steps // 2 else min(sub_o, sub_c)), 2)
                        w_st = st + timedelta(minutes=s * sub_mins)
                        w_en = w_st + timedelta(minutes=sub_mins)
                        sub_bars.append({
                            "trading_symbol": trading_symbol,
                            "interval": interval,
                            "start_time": w_st.isoformat(),
                            "end_time": w_en.isoformat(),
                            "time": int(w_st.timestamp()),
                            "open": sub_o,
                            "high": sub_h,
                            "low": sub_l,
                            "close": sub_c,
                            "volume": max(1, vol // steps),
                            "is_completed": True,
                            "source": b["source"],
                        })
                result = sub_bars[-limit:]
            else:
                result = aggregate_candles(base_list, interval)[-limit:]
        else:
            result = [
                {
                    "trading_symbol": r.trading_symbol,
                    "interval": r.interval,
                    "start_time": to_ist(r.start_time).isoformat(),
                    "end_time": to_ist(r.end_time).isoformat(),
                    "time": int(to_ist(r.start_time).timestamp()),
                    "open": float(r.open),
                    "high": float(r.high),
                    "low": float(r.low),
                    "close": float(r.close),
                    "volume": r.volume,
                    "is_completed": r.is_completed,
                    "source": r.source,
                }
                for r in rows[-limit:]
            ]

        if self.is_replay_active():
            forming = candlestick_engine.get_forming_candle(trading_symbol, interval)
            if forming:
                if result and result[-1]["start_time"] == forming["start_time"]:
                    result[-1] = forming
                else:
                    result.append(forming)
        return result


market_data_engine = MarketDataEngine()
