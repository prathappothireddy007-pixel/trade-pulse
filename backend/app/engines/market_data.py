from datetime import datetime, timedelta
import math
from decimal import Decimal
from typing import Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.market_hours import IST, INTERVAL_MINUTES_MAP, align_candle_window, now_ist, to_ist
from app.engines.candlestick import aggregate_candles, candlestick_engine
from app.models.market import Candle, Instrument, MarketTick

settings = get_settings()


class MarketDataEngine:
    """
    Market data engine with strict source labeling and freshness tracking.
    Uses Historical Replay / Simulated Feed when live broker credentials are not connected.
    Never labels simulated prices as live exchange data.
    """

    def __init__(self) -> None:
        self._latest_quotes: dict[str, dict] = {}
        self._replay_step: int = 0
        self._feed_paused: bool = False
        self._simulate_interruption: bool = False
        self._provider_name: str = "HISTORICAL_REPLAY"

    def set_interruption(self, interrupted: bool) -> None:
        self._simulate_interruption = interrupted

    def set_feed_paused(self, paused: bool) -> None:
        self._feed_paused = paused

    def is_interrupted(self) -> bool:
        return self._simulate_interruption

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

    def load_initial_quotes_from_db(self, db: Session) -> None:
        instruments = db.query(Instrument).filter(Instrument.is_active == True).all()
        now = now_ist()
        for inst in instruments:
            latest_tick = (
                db.query(MarketTick)
                .filter(MarketTick.trading_symbol == inst.trading_symbol)
                .order_by(MarketTick.timestamp.desc())
                .first()
            )
            if latest_tick:
                ltp = float(latest_tick.ltp)
                prev_close = float(latest_tick.prev_close)
                change = ltp - prev_close
                pct = (change / prev_close * 100.0) if prev_close else 0.0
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
                    "timestamp": now.isoformat(),
                    "provider": "HISTORICAL_REPLAY",
                    "is_simulated": True,
                    "freshness": "FRESH",
                }

    def step_replay_ticks(self, db: Session) -> list[tuple[dict, Optional[dict]]]:
        """
        Advance deterministic replay wave across active underlying & option instruments.
        Uses deterministic harmonic curve (not random noise) so tests & replay are reproducible,
        and explicitly flags every quote as HISTORICAL_REPLAY / is_simulated=True.
        """
        if self._simulate_interruption or self._feed_paused:
            return []

        if not self._latest_quotes:
            self.load_initial_quotes_from_db(db)

        self._replay_step += 1
        now = now_ist()
        updates: list[tuple[dict, Optional[dict]]] = []

        # Base indices & equities move via deterministic multi-harmonic wave
        base_instruments = db.query(Instrument).filter(
            Instrument.is_active == True,
            Instrument.instrument_type.in_(["INDEX", "EQ"]),
        ).all()

        underlying_moves: dict[str, float] = {}
        for idx, inst in enumerate(base_instruments):
            q = self._latest_quotes.get(inst.trading_symbol)
            if not q:
                continue
            prev_ltp = q["ltp"]
            # Deterministic intraday wave + slight drift
            phase = self._replay_step * 0.22 + idx * 0.9
            delta_pct = 0.0008 * math.sin(phase) + 0.0004 * math.cos(phase * 0.53)
            new_ltp = max(1.0, round(prev_ltp * (1.0 + delta_pct), 2))
            tick_vol = int(max(50, 400 + 250 * abs(math.sin(phase * 1.7))))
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

            underlying_moves[inst.symbol] = delta_pct

            _, closed_bar = candlestick_engine.process_tick(
                trading_symbol=inst.trading_symbol,
                price=Decimal(str(new_ltp)),
                tick_time=now,
                tick_volume=tick_vol,
                interval="5m",
                source="HISTORICAL_REPLAY",
                db=db,
            )
            updates.append((dict(q), closed_bar))

        # Update option premiums coherently with underlying moves (Delta approximation + time decay)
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
            # Intrinsic + smoothed time value
            intrinsic = max(0.0, spot - strike) if opt.instrument_type == "CE" else max(0.0, strike - spot)
            moneyness = abs(spot - strike) / max(spot, 1.0)
            time_val = max(4.0, (spot * 0.0085) * math.exp(-moneyness * 28.0))
            new_prem = max(0.5, round(intrinsic + time_val, 2))
            tick_vol = int(max(opt.lot_size, opt.lot_size * (10 + int(8 * abs(math.sin(self._replay_step * 0.3))))))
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

            _, closed_bar = candlestick_engine.process_tick(
                trading_symbol=opt.trading_symbol,
                price=Decimal(str(new_prem)),
                tick_time=now,
                tick_volume=tick_vol,
                interval="5m",
                source="HISTORICAL_REPLAY",
                db=db,
            )
            updates.append((dict(q), closed_bar))

        db.commit()
        return updates

    def get_quote(self, trading_symbol: str) -> Optional[dict]:
        return self._latest_quotes.get(trading_symbol)

    def get_all_quotes(self) -> list[dict]:
        return list(self._latest_quotes.values())

    def get_candles(
        self,
        db: Session,
        trading_symbol: str,
        interval: str = "5m",
        limit: int = 300,
    ) -> list[dict]:
        # Load stored 5m (or exact interval) candles from DB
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
            # For 1m/3m when only 5m seed exists, synthesize deterministic sub-bars so chart never appears empty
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

        forming = candlestick_engine.get_forming_candle(trading_symbol, interval)
        if forming:
            if result and result[-1]["start_time"] == forming["start_time"]:
                result[-1] = forming
            else:
                result.append(forming)
        return result


market_data_engine = MarketDataEngine()
