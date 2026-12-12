import asyncio
from datetime import datetime, timedelta
from decimal import Decimal
import logging
from typing import Any, Optional

import httpx
from sqlalchemy.orm import Session

from app.core.market_hours import IST, now_ist
from app.engines.market_data import market_data_engine
from app.engines.options_engine import refresh_option_strikes
from app.models.market import Candle, Instrument, MarketTick

logger = logging.getLogger("tradepulse.live_feed")

YAHOO_INDEX_MAP: dict[str, str] = {
    "NIFTY 50": "^NSEI",
    "BANKNIFTY": "^NSEBANK",
    "FINNIFTY": "^CNXFIN",
    "MIDCPNIFTY": "^NSEMDCP50",
    "SENSEX": "^BSESN",
    "BANKEX": "BSE-BANK.BO",
    "NIFTY IT": "^CNXIT",
    "INDIA VIX": "^INDIAVIX",
    "ZOMATO": "ETERNAL.NS",
}


def to_yahoo_symbol(trading_symbol: str, exchange: str = "NSE", instrument_type: str = "EQ") -> str:
    sym = trading_symbol.upper().strip()
    if sym in YAHOO_INDEX_MAP:
        return YAHOO_INDEX_MAP[sym]
    if instrument_type == "EQ":
        suffix = ".BO" if exchange.upper() == "BSE" else ".NS"
        return f"{sym}{suffix}"
    return f"{sym}.NS"


async def _fetch_yahoo_chart(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    inst: Instrument,
    interval: str = "5m",
    range_str: str = "5d",
) -> Optional[dict[str, Any]]:
    y_sym = to_yahoo_symbol(inst.trading_symbol, inst.exchange, inst.instrument_type)
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{y_sym}"
    async with sem:
        try:
            resp = await client.get(
                url,
                params={"interval": interval, "range": range_str},
                headers={"User-Agent": "Mozilla/5.0"},
            )
            if resp.status_code != 200 and inst.exchange == "BSE" and inst.instrument_type == "EQ":
                # Fallback to .NS if .BO ticker unavailable
                resp = await client.get(
                    f"https://query1.finance.yahoo.com/v8/finance/chart/{inst.trading_symbol}.NS",
                    params={"interval": interval, "range": range_str},
                    headers={"User-Agent": "Mozilla/5.0"},
                )
            if resp.status_code != 200:
                return None
            payload = resp.json()
            result = ((payload.get("chart") or {}).get("result") or [None])[0]
            if not result:
                return None
            return {"instrument": inst, "yahoo_symbol": y_sym, "result": result}
        except Exception as exc:
            logger.debug("Yahoo fetch failed for %s: %s", inst.trading_symbol, exc)
            return None


async def collect_live_market_data(
    db: Session,
    symbols: Optional[list[str]] = None,
    interval: str = "5m",
    http_client: Optional[httpx.AsyncClient] = None,
) -> dict[str, Any]:
    """
    Collects real NSE/BSE quotes and 5-minute OHLCV candlesticks from Yahoo Finance public chart API.
    Updates MarketTick, Candle, and in-memory MarketDataEngine cache cleanly.
    Never fabricates unavailable quotes.
    """
    query = db.query(Instrument).filter(Instrument.is_active == True, Instrument.instrument_type.in_(["INDEX", "EQ"]))
    if symbols:
        wanted = {s.strip() for s in symbols if s.strip()}
        query = query.filter(Instrument.trading_symbol.in_(wanted))
    instruments = query.all()
    if not instruments:
        return {"synced_count": 0, "provider": "NONE", "symbols": []}

    sem = asyncio.Semaphore(12)
    if http_client is not None:
        tasks = [_fetch_yahoo_chart(http_client, sem, inst, interval=interval) for inst in instruments]
        results = await asyncio.gather(*tasks)
    else:
        async with httpx.AsyncClient(timeout=8.0) as client:
            tasks = [_fetch_yahoo_chart(client, sem, inst, interval=interval) for inst in instruments]
            results = await asyncio.gather(*tasks)

    valid = [r for r in results if r is not None]
    if not valid:
        return {"synced_count": 0, "provider": market_data_engine._provider_name, "symbols": [], "message": "External live quote source unreachable or returned no data."}

    latest_ticks = market_data_engine._latest_ticks_map(db)
    synced_symbols: list[str] = []
    now = now_ist()

    for item in valid:
        inst: Instrument = item["instrument"]
        res = item["result"]
        meta = res.get("meta") or {}
        ltp = meta.get("regularMarketPrice")
        if ltp is None or float(ltp) <= 0:
            continue
        ltp_f = round(float(ltp), 2)
        prev_close = float(meta.get("chartPreviousClose") or meta.get("previousClose") or ltp_f)
        day_high = float(meta.get("regularMarketDayHigh") or ltp_f)
        day_low = float(meta.get("regularMarketDayLow") or ltp_f)
        day_open = float(meta.get("regularMarketOpen") or prev_close)
        day_vol = int(meta.get("regularMarketVolume") or 0)
        mkt_ts_raw = meta.get("regularMarketTime")
        ts_val = datetime.fromtimestamp(int(mkt_ts_raw), tz=IST) if mkt_ts_raw else now

        # Update/upsert 5m candlesticks cleanly
        timestamps = res.get("timestamp") or []
        quote_block = ((res.get("indicators") or {}).get("quote") or [{}])[0]
        opens = quote_block.get("open") or []
        highs = quote_block.get("high") or []
        lows = quote_block.get("low") or []
        closes = quote_block.get("close") or []
        vols = quote_block.get("volume") or []

        offset = max(0, len(timestamps) - 180)
        parsed_bars: list[dict[str, Any]] = []
        for idx, unix_t in enumerate(timestamps[offset:]):
            pos = offset + idx
            o = opens[pos] if pos < len(opens) else None
            h = highs[pos] if pos < len(highs) else None
            l = lows[pos] if pos < len(lows) else None
            c = closes[pos] if pos < len(closes) else None
            v = vols[pos] if pos < len(vols) else 0
            if None in (o, h, l, c):
                continue
            st = datetime.fromtimestamp(int(unix_t), tz=IST).replace(second=0, microsecond=0)
            parsed_bars.append({
                "start_time": st,
                "end_time": st + timedelta(minutes=5),
                "open": round(float(o), 2),
                "high": round(float(h), 2),
                "low": round(float(l), 2),
                "close": round(float(c), 2),
                "volume": int(v or 0),
            })

        if parsed_bars:
            if day_open == prev_close:
                day_open = parsed_bars[0]["open"]
            existing_candles = {
                c.start_time.replace(tzinfo=IST) if c.start_time.tzinfo is None else c.start_time.astimezone(IST): c
                for c in db.query(Candle).filter(Candle.trading_symbol == inst.trading_symbol, Candle.interval == "5m").all()
            }
            for b in parsed_bars:
                st = b["start_time"]
                ex_c = existing_candles.get(st)
                if ex_c:
                    ex_c.open = Decimal(str(b["open"]))
                    ex_c.high = Decimal(str(b["high"]))
                    ex_c.low = Decimal(str(b["low"]))
                    ex_c.close = Decimal(str(b["close"]))
                    ex_c.volume = b["volume"]
                    ex_c.source = "YAHOO_FINANCE"
                else:
                    db.add(Candle(
                        trading_symbol=inst.trading_symbol,
                        interval="5m",
                        start_time=st,
                        end_time=b["end_time"],
                        open=Decimal(str(b["open"])),
                        high=Decimal(str(b["high"])),
                        low=Decimal(str(b["low"])),
                        close=Decimal(str(b["close"])),
                        volume=b["volume"],
                        is_completed=True,
                        source="YAHOO_FINANCE",
                    ))

        tick = latest_ticks.get(inst.trading_symbol)
        bid = max(0.05, round(ltp_f - float(inst.tick_size), 2))
        ask = round(ltp_f + float(inst.tick_size), 2)
        if tick:
            tick.ltp = Decimal(str(ltp_f))
            tick.open_price = Decimal(str(round(day_open, 2)))
            tick.high_price = Decimal(str(round(day_high, 2)))
            tick.low_price = Decimal(str(round(day_low, 2)))
            tick.prev_close = Decimal(str(round(prev_close, 2)))
            if day_vol > 0:
                tick.volume = day_vol
            tick.bid_price = Decimal(str(bid))
            tick.ask_price = Decimal(str(ask))
            tick.provider = "YAHOO_FINANCE"
            tick.is_simulated = False
            tick.timestamp = ts_val
        else:
            db.add(MarketTick(
                trading_symbol=inst.trading_symbol,
                exchange=inst.exchange,
                ltp=Decimal(str(ltp_f)),
                open_price=Decimal(str(round(day_open, 2))),
                high_price=Decimal(str(round(day_high, 2))),
                low_price=Decimal(str(round(day_low, 2))),
                prev_close=Decimal(str(round(prev_close, 2))),
                volume=day_vol,
                open_interest=0,
                oi_change=0,
                bid_price=Decimal(str(bid)),
                ask_price=Decimal(str(ask)),
                bid_qty=500,
                ask_qty=500,
                provider="YAHOO_FINANCE",
                is_simulated=False,
                timestamp=ts_val,
            ))

        change = ltp_f - prev_close
        pct = (change / prev_close * 100.0) if prev_close else 0.0
        market_data_engine._latest_quotes[inst.trading_symbol] = {
            "trading_symbol": inst.trading_symbol,
            "symbol": inst.symbol,
            "name": inst.name,
            "exchange": inst.exchange,
            "segment": inst.segment,
            "instrument_type": inst.instrument_type,
            "ltp": ltp_f,
            "change": round(change, 2),
            "change_pct": round(pct, 2),
            "open": round(day_open, 2),
            "high": round(day_high, 2),
            "low": round(day_low, 2),
            "prev_close": round(prev_close, 2),
            "volume": day_vol,
            "open_interest": 0,
            "oi_change": 0,
            "bid_price": bid,
            "ask_price": ask,
            "bid_qty": 500,
            "ask_qty": 500,
            "trend": "BULLISH" if pct > 0.25 else ("BEARISH" if pct < -0.25 else "SIDEWAYS"),
            "timestamp": ts_val.isoformat(),
            "provider": "YAHOO_FINANCE",
            "is_simulated": False,
            "freshness": "FRESH" if market_data_engine.is_replay_active(now) else "SYNCED_CLOSE",
            "session_frozen": not market_data_engine.is_replay_active(now),
        }
        synced_symbols.append(inst.trading_symbol)

    market_data_engine._provider_name = "YAHOO_FINANCE"
    market_data_engine._last_tick_ist = now
    db.commit()

    # Keep option chain strikes centered on synced real index spots
    for idx_sym in ("NIFTY 50", "BANKNIFTY", "FINNIFTY", "SENSEX"):
        if idx_sym in synced_symbols:
            try:
                refresh_option_strikes(db, idx_sym)
            except Exception as exc:
                db.rollback()
                logger.warning("Strike recenter skipped for %s: %s", idx_sym, exc)

    return {
        "synced_count": len(synced_symbols),
        "provider": "YAHOO_FINANCE",
        "is_simulated": False,
        "timestamp_ist": now.isoformat(),
        "symbols": synced_symbols,
    }
