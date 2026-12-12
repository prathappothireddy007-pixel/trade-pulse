import logging
import os
import time as _time
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_admin
from app.core.database import get_db
from app.core.market_hours import get_market_status
from app.engines.candlestick import to_heikin_ashi
from app.engines.indicators import candles_to_df, compute_indicator_series, detect_candlestick_patterns
from app.engines.market_data import market_data_engine
from app.engines.order_engine import order_engine
from app.models.market import Instrument, Watchlist, WatchlistItem
from app.models.user import User

router = APIRouter(prefix="/api/market", tags=["Market Data & Scanner"])
logger = logging.getLogger("tradepulse.market")
_last_serverless_step = 0.0


@router.get("/status")
def market_status():
    s = get_market_status()
    is_sim = market_data_engine._provider_name == "HISTORICAL_REPLAY"
    return {
        "ist_now": s.ist_now,
        "ist_date": s.ist_date,
        "ist_time": s.ist_time,
        "status": s.status,
        "session_name": s.session_name,
        "is_open_for_trading": s.is_open_for_trading,
        "is_holiday": s.is_holiday,
        "holiday_name": s.holiday_name,
        "next_open_ist": s.next_open_ist,
        "feed_interrupted": market_data_engine.is_interrupted(),
        "replay_active": market_data_engine.is_replay_active(),
        "last_tick_ist": market_data_engine.last_tick_ist,
        "data_provider": market_data_engine._provider_name,
        "is_simulated_feed": is_sim,
    }


@router.post("/sync-live")
async def sync_live_market_data(
    symbols: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.engines.live_feed import collect_live_market_data

    sym_list = [s.strip() for s in symbols.split(",") if s.strip()] if symbols else None
    try:
        return await collect_live_market_data(db, symbols=sym_list)
    except Exception as exc:
        db.rollback()
        logger.exception("Live market data sync failed: %s", exc)
        raise HTTPException(status_code=502, detail=f"Live market data sync failed: {exc}")


@router.get("/instruments")
def list_instruments(
    q: Optional[str] = Query(None),
    exchange: Optional[str] = Query(None),
    segment: Optional[str] = Query(None),
    include_options: bool = Query(False),
    db: Session = Depends(get_db),
):
    query = db.query(Instrument).filter(Instrument.is_active == True)
    if not include_options:
        query = query.filter(Instrument.instrument_type.in_(["INDEX", "EQ", "FUT"]))
    if exchange:
        query = query.filter(Instrument.exchange == exchange.upper())
    if segment:
        query = query.filter(Instrument.segment == segment.upper())
    items = query.order_by(Instrument.segment.desc(), Instrument.symbol.asc()).all()
    if q:
        ql = q.strip().lower()
        items = [i for i in items if ql in i.symbol.lower() or ql in i.trading_symbol.lower() or ql in i.name.lower()]
    return [
        {
            "id": i.id,
            "symbol": i.symbol,
            "trading_symbol": i.trading_symbol,
            "name": i.name,
            "exchange": i.exchange,
            "segment": i.segment,
            "instrument_type": i.instrument_type,
            "lot_size": i.lot_size,
            "tick_size": float(i.tick_size),
            "strike_interval": float(i.strike_interval) if i.strike_interval else None,
            "sector": i.sector,
            "market_cap_cr": float(i.market_cap_cr) if i.market_cap_cr else None,
            "is_fo_eligible": i.is_fo_eligible,
            "expiry_date": i.expiry_date.isoformat() if i.expiry_date else None,
            "source": i.source,
        }
        for i in items
    ]


@router.get("/quotes")
def get_quotes(symbols: Optional[str] = Query(None), db: Session = Depends(get_db)):
    global _last_serverless_step
    if os.getenv("VERCEL") and (_time.monotonic() - _last_serverless_step) >= 2.0:
        _last_serverless_step = _time.monotonic()
        try:
            if market_data_engine.is_replay_active():
                market_data_engine.step_replay_ticks(db)
            else:
                market_data_engine.load_initial_quotes_from_db(db)
            order_engine.monitor_open_positions(db)
        except Exception as exc:
            db.rollback()
            logger.warning("Serverless quote refresh skipped on transient error: %s", exc)
    all_q = market_data_engine.get_all_quotes()
    if symbols:
        wanted = {s.strip() for s in symbols.split(",") if s.strip()}
        all_q = [q for q in all_q if q["trading_symbol"] in wanted or q["symbol"] in wanted]
    else:
        all_q = [q for q in all_q if q["instrument_type"] in ("INDEX", "EQ")]
    return {
        "feed_interrupted": market_data_engine.is_interrupted(),
        "is_simulated": market_data_engine._provider_name == "HISTORICAL_REPLAY",
        "provider": market_data_engine._provider_name,
        "quotes": all_q,
    }


@router.get("/candles")
def get_candles(
    symbol: str = Query("NIFTY 50"),
    interval: str = Query("5m"),
    chart_type: str = Query("candlestick"),
    limit: int = Query(250, ge=10, le=1000),
    db: Session = Depends(get_db),
):
    candles = market_data_engine.get_candles(db, trading_symbol=symbol, interval=interval, limit=limit)
    if chart_type.lower() == "heikin_ashi":
        candles = to_heikin_ashi(candles)
    freshness = market_data_engine.get_data_freshness(symbol)
    return {
        "trading_symbol": symbol,
        "interval": interval,
        "chart_type": chart_type,
        "freshness": freshness,
        "candles": candles,
    }


class IndicatorComputeReq(BaseModel):
    symbol: str = "NIFTY 50"
    interval: str = "5m"
    indicators: list[dict[str, Any]] = []


@router.post("/indicators")
def compute_indicators(req: IndicatorComputeReq, db: Session = Depends(get_db)):
    candles = market_data_engine.get_candles(db, trading_symbol=req.symbol, interval=req.interval, limit=300)
    if not candles:
        return {"symbol": req.symbol, "results": {}}
    df = candles_to_df(candles)
    times = [c["time"] for c in candles]
    out: dict[str, Any] = {}
    for spec in req.indicators:
        ind_type = spec.get("type", "EMA")
        params = spec.get("params") or {}
        key = spec.get("key") or f"{ind_type}_{'_'.join(str(v) for v in params.values())}"
        try:
            series = compute_indicator_series(df, ind_type, params)
            out[key] = {"type": ind_type, "params": params, "times": times, "series": series}
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
    return {"symbol": req.symbol, "interval": req.interval, "results": out}


@router.get("/patterns")
def get_patterns(symbol: str = Query("NIFTY 50"), interval: str = Query("5m"), db: Session = Depends(get_db)):
    candles = market_data_engine.get_candles(db, trading_symbol=symbol, interval=interval, limit=200)
    patterns = detect_candlestick_patterns(candles)
    return {"symbol": symbol, "interval": interval, "patterns": patterns[-30:]}


@router.get("/scanner")
def run_scanner(
    min_price: Optional[float] = None,
    max_price: Optional[float] = None,
    min_change_pct: Optional[float] = None,
    max_change_pct: Optional[float] = None,
    rsi_min: Optional[float] = None,
    rsi_max: Optional[float] = None,
    vwap_relation: Optional[str] = None,  # ABOVE | BELOW
    supertrend_dir: Optional[str] = None,  # BULLISH | BEARISH
    unusual_volume: bool = False,
    db: Session = Depends(get_db),
):
    instruments = db.query(Instrument).filter(Instrument.instrument_type.in_(["INDEX", "EQ"]), Instrument.is_active == True).all()
    results = []
    for inst in instruments:
        q = market_data_engine.get_quote(inst.trading_symbol)
        if not q:
            continue
        ltp = q["ltp"]
        chg_pct = q["change_pct"]
        if min_price is not None and ltp < min_price:
            continue
        if max_price is not None and ltp > max_price:
            continue
        if min_change_pct is not None and chg_pct < min_change_pct:
            continue
        if max_change_pct is not None and chg_pct > max_change_pct:
            continue

        candles = market_data_engine.get_candles(db, inst.trading_symbol, "5m", 100)
        if len(candles) < 30:
            continue
        df = candles_to_df(candles)
        rsi_val = compute_indicator_series(df, "RSI", {"period": 14})["value"][-1] or 50.0
        vwap_val = compute_indicator_series(df, "VWAP", {})["value"][-1] or ltp
        st_dir = compute_indicator_series(df, "SUPERTREND", {"period": 10, "multiplier": 3.0})["direction"][-1] or 1
        ema20 = compute_indicator_series(df, "EMA", {"period": 20})["value"][-1] or ltp
        vol_sma = compute_indicator_series(df, "VOLUME_SMA", {"period": 20})["value"][-1] or 1.0
        last_vol = candles[-1]["volume"]
        vol_ratio = round(last_vol / max(vol_sma, 1.0), 2)
        patterns = detect_candlestick_patterns(candles)
        last_pattern = patterns[-1]["pattern"] if patterns and patterns[-1]["index"] >= len(candles) - 3 else None

        if rsi_min is not None and rsi_val < rsi_min:
            continue
        if rsi_max is not None and rsi_val > rsi_max:
            continue
        if vwap_relation == "ABOVE" and ltp <= vwap_val:
            continue
        if vwap_relation == "BELOW" and ltp >= vwap_val:
            continue
        st_label = "BULLISH" if st_dir > 0 else "BEARISH"
        if supertrend_dir and st_label != supertrend_dir.upper():
            continue
        if unusual_volume and vol_ratio < 1.2:
            continue

        prev_high = max(c["high"] for c in candles[-75:-1]) if len(candles) > 2 else ltp
        prev_low = min(c["low"] for c in candles[-75:-1]) if len(candles) > 2 else ltp

        results.append({
            "trading_symbol": inst.trading_symbol,
            "name": inst.name,
            "exchange": inst.exchange,
            "segment": inst.segment,
            "market_cap_cr": float(inst.market_cap_cr) if inst.market_cap_cr else None,
            "ltp": ltp,
            "change_pct": chg_pct,
            "volume": q["volume"],
            "volume_ratio": vol_ratio,
            "rsi_14": round(rsi_val, 2),
            "vwap": round(vwap_val, 2),
            "vwap_status": "ABOVE" if ltp >= vwap_val else "BELOW",
            "ema_20": round(ema20, 2),
            "supertrend": st_label,
            "breakout": "HIGH_BREAKOUT" if ltp >= prev_high else ("LOW_BREAKDOWN" if ltp <= prev_low else "NONE"),
            "recent_pattern": last_pattern,
            "timestamp": q["timestamp"],
            "source": q["provider"],
        })
    return {"count": len(results), "results": results}


@router.get("/watchlists")
def get_watchlists(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    wls = db.query(Watchlist).filter(Watchlist.user_id == current_user.id).all()
    if not wls:
        wl = Watchlist(user_id=current_user.id, name="Indian Indices & Leaders", is_default=True)
        db.add(wl)
        db.flush()
        from app.seed import DEFAULT_WATCHLIST_SYMBOLS
        for idx, sym in enumerate(DEFAULT_WATCHLIST_SYMBOLS):
            if db.query(Instrument).filter(Instrument.trading_symbol == sym).first():
                db.add(WatchlistItem(watchlist_id=wl.id, trading_symbol=sym, sort_order=idx, is_favorite=(idx < 4)))
        db.commit()
        wls = [wl]
    out = []
    for w in wls:
        items = []
        for it in w.items:
            q = market_data_engine.get_quote(it.trading_symbol) or {}
            items.append({
                "id": it.id,
                "trading_symbol": it.trading_symbol,
                "sort_order": it.sort_order,
                "is_favorite": it.is_favorite,
                "quote": q,
            })
        out.append({"id": w.id, "name": w.name, "is_default": w.is_default, "items": items})
    return out


class WatchlistAddReq(BaseModel):
    watchlist_id: int
    trading_symbol: str


class WatchlistReorderReq(BaseModel):
    watchlist_id: int
    ordered_symbols: list[str]


class WatchlistCreateReq(BaseModel):
    name: str


class WatchlistBulkAddReq(BaseModel):
    watchlist_id: int
    symbols: list[str]


@router.post("/watchlists/create")
def create_watchlist(req: WatchlistCreateReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    clean_name = req.name.strip()[:80]
    if not clean_name:
        raise HTTPException(status_code=400, detail="Watchlist name is required.")
    wl = Watchlist(user_id=current_user.id, name=clean_name, is_default=False)
    db.add(wl)
    db.commit()
    db.refresh(wl)
    return {"id": wl.id, "name": wl.name}


@router.delete("/watchlists/{watchlist_id}")
def delete_watchlist(watchlist_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    wl = db.query(Watchlist).filter(Watchlist.id == watchlist_id, Watchlist.user_id == current_user.id).first()
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found.")
    if wl.is_default:
        raise HTTPException(status_code=400, detail="Default watchlist cannot be deleted.")
    db.delete(wl)
    db.commit()
    return {"deleted": True}


@router.post("/watchlists/bulk-add")
def bulk_add_to_watchlist(req: WatchlistBulkAddReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    wl = db.query(Watchlist).filter(Watchlist.id == req.watchlist_id, Watchlist.user_id == current_user.id).first()
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found.")
    existing = {it.trading_symbol for it in wl.items}
    added = 0
    for sym in req.symbols:
        clean = sym.strip()
        if not clean or clean in existing:
            continue
        inst = db.query(Instrument).filter(Instrument.trading_symbol == clean).first()
        if inst:
            db.add(WatchlistItem(watchlist_id=wl.id, trading_symbol=clean, sort_order=len(wl.items) + added))
            existing.add(clean)
            added += 1
    db.commit()
    return {"added": added}


@router.post("/watchlists/add")
def add_to_watchlist(req: WatchlistAddReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    wl = db.query(Watchlist).filter(Watchlist.id == req.watchlist_id, Watchlist.user_id == current_user.id).first()
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found.")
    inst = db.query(Instrument).filter(Instrument.trading_symbol == req.trading_symbol).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Instrument not found in instrument master.")
    existing = db.query(WatchlistItem).filter(WatchlistItem.watchlist_id == wl.id, WatchlistItem.trading_symbol == req.trading_symbol).first()
    if not existing:
        db.add(WatchlistItem(watchlist_id=wl.id, trading_symbol=req.trading_symbol, sort_order=len(wl.items)))
        db.commit()
    return {"status": "ok"}


@router.delete("/watchlists/{watchlist_id}/item/{symbol}")
def remove_from_watchlist(watchlist_id: int, symbol: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    wl = db.query(Watchlist).filter(Watchlist.id == watchlist_id, Watchlist.user_id == current_user.id).first()
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found.")
    db.query(WatchlistItem).filter(WatchlistItem.watchlist_id == wl.id, WatchlistItem.trading_symbol == symbol).delete()
    db.commit()
    return {"status": "ok"}


@router.post("/watchlists/reorder")
def reorder_watchlist(req: WatchlistReorderReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    wl = db.query(Watchlist).filter(Watchlist.id == req.watchlist_id, Watchlist.user_id == current_user.id).first()
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found.")
    for idx, sym in enumerate(req.ordered_symbols):
        item = db.query(WatchlistItem).filter(WatchlistItem.watchlist_id == wl.id, WatchlistItem.trading_symbol == sym).first()
        if item:
            item.sort_order = idx
    db.commit()
    return {"status": "ok"}


@router.post("/watchlists/favorite/{item_id}")
def toggle_favorite(item_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    it = db.query(WatchlistItem).join(Watchlist).filter(WatchlistItem.id == item_id, Watchlist.user_id == current_user.id).first()
    if not it:
        raise HTTPException(status_code=404, detail="Item not found.")
    it.is_favorite = not it.is_favorite
    db.commit()
    return {"id": it.id, "is_favorite": it.is_favorite}


@router.post("/simulate-interruption")
def toggle_interruption(interrupted: bool, current_user: User = Depends(require_admin)):
    market_data_engine.set_interruption(interrupted)
    return {"feed_interrupted": market_data_engine.is_interrupted()}
