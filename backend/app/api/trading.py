from decimal import Decimal
import math
import os
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_user_mode
from app.core.config import get_settings
from app.core.database import get_db
from app.core.market_hours import to_ist
from app.engines.market_data import market_data_engine
from app.engines.order_engine import order_engine
from app.engines.risk_engine import (
    ALL_MODES,
    effective_execution_bucket,
    is_live_mode,
    risk_engine,
)
from app.models.analytics import AuditLog, BrokerConnection, SystemEvent
from app.models.market import Instrument
from app.models.strategy import Strategy
from app.models.trading import Order, PaperAccount, Position
from app.models.user import User, UserPreference
from app.workers.trading_worker import trading_worker

router = APIRouter(prefix="/api/trading", tags=["Trading, Orders & Emergency Controls"])
settings = get_settings()


@router.get("/mode")
def get_mode(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mode = get_user_mode(db, current_user.id)
    return {"trading_mode": mode, "allow_live_trading_setting": settings.ALLOW_LIVE_TRADING}


@router.get("/prelive-checklist")
def prelive_checklist(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return risk_engine.get_prelive_checklist(db, current_user.id)


@router.get("/funds")
def get_trading_funds(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mode = get_user_mode(db, current_user.id)
    if is_live_mode(mode):
        broker = risk_engine.get_active_live_broker(db, current_user.id)
        if not broker:
            return {
                "execution_mode": mode,
                "is_simulated": False,
                "connected": False,
                "available_balance": 0.0,
                "used_margin": 0.0,
                "available_margin": 0.0,
                "collateral": 0.0,
                "equity": 0.0,
                "message": "No connected live broker account. Sync a verified broker in Broker Connections.",
            }
        funds = broker.account_funds_json or {}
        return {
            "execution_mode": mode,
            "is_simulated": False,
            "connected": True,
            "broker_name": broker.display_name,
            "available_balance": float(funds.get("available_balance", 0.0)),
            "used_margin": float(funds.get("used_margin", 0.0)),
            "available_margin": float(funds.get("available_margin", 0.0)),
            "collateral": float(funds.get("collateral", 0.0)),
            "equity": float(funds.get("equity", 0.0)),
            "synced_at": funds.get("synced_at"),
        }

    acct = order_engine.get_or_create_paper_account(db, current_user.id)
    return {
        "execution_mode": mode,
        "is_simulated": True,
        "connected": True,
        "broker_name": "Simulated Paper Broker",
        "available_balance": float(acct.available_balance),
        "used_margin": float(acct.used_margin),
        "available_margin": float(acct.available_balance),
        "collateral": 0.0,
        "equity": float(acct.available_balance + acct.used_margin),
    }


class ModeChangeReq(BaseModel):
    trading_mode: str  # OBSERVATION | SIGNAL | PAPER | MANUAL_LIVE | AUTO_LIVE | LIVE
    confirm_live_acknowledgment: bool = False


@router.post("/mode")
def set_mode(req: ModeChangeReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mode = req.trading_mode.upper()
    if mode not in ALL_MODES:
        raise HTTPException(status_code=400, detail="Invalid trading mode.")
    if is_live_mode(mode):
        if not req.confirm_live_acknowledgment:
            raise HTTPException(status_code=400, detail="Explicit confirmation required to enter a LIVE trading mode.")
        checklist = risk_engine.get_prelive_checklist(db, current_user.id)
        if mode == "AUTO_LIVE" and not checklist["eligible_auto_live"]:
            failed = [c["detail"] for c in checklist["checks"] if not c["passed"]]
            raise HTTPException(status_code=403, detail=failed[0] if failed else "Pre-live checks incomplete for AUTO_LIVE.")
        if mode in ("MANUAL_LIVE", "LIVE") and not checklist["eligible_manual_live"]:
            failed = [c["detail"] for c in checklist["checks"] if "MANUAL_LIVE" in c["required_for"] and not c["passed"]]
            raise HTTPException(status_code=403, detail=failed[0] if failed else "Pre-live checks incomplete for MANUAL_LIVE.")

    pref = db.query(UserPreference).filter(UserPreference.user_id == current_user.id).first()
    if pref:
        pref.trading_mode = mode
    db.add(AuditLog(user_id=current_user.id, action="MODE_CHANGED", resource="trading_mode", details_json={"mode": mode}))
    db.commit()
    return {"trading_mode": mode}


@router.get("/paper-account")
def get_paper_account(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    acct = order_engine.get_or_create_paper_account(db, current_user.id)
    return {
        "starting_balance": float(acct.starting_balance),
        "available_balance": float(acct.available_balance),
        "used_margin": float(acct.used_margin),
        "realized_pnl": float(acct.realized_pnl),
        "total_charges": float(acct.total_charges),
        "slippage_bps": float(acct.slippage_bps),
        "brokerage_per_order": float(acct.brokerage_per_order),
        "reset_count": acct.reset_count,
        "is_simulated": True,
    }


class PaperResetReq(BaseModel):
    starting_balance: float = Field(default=1000000.0, ge=10000.0, le=100000000.0)
    slippage_bps: float = Field(default=5.0, ge=0.0, le=100.0)
    brokerage_per_order: float = Field(default=20.0, ge=0.0, le=500.0)


@router.post("/paper-account/reset")
def reset_paper_account(req: PaperResetReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    acct = order_engine.get_or_create_paper_account(db, current_user.id)
    db.query(Position).filter(Position.user_id == current_user.id, Position.execution_mode == "PAPER", Position.status == "OPEN").update({"status": "CLOSED", "exit_reason": "Paper Account Reset"})
    acct.starting_balance = Decimal(str(req.starting_balance))
    acct.available_balance = Decimal(str(req.starting_balance))
    acct.used_margin = Decimal("0")
    acct.realized_pnl = Decimal("0")
    acct.total_charges = Decimal("0")
    acct.slippage_bps = Decimal(str(req.slippage_bps))
    acct.brokerage_per_order = Decimal(str(req.brokerage_per_order))
    acct.reset_count += 1
    db.add(AuditLog(user_id=current_user.id, action="PAPER_ACCOUNT_RESET", resource="paper_account", details_json=req.model_dump()))
    db.commit()
    return {"status": "reset", "starting_balance": float(acct.starting_balance)}


class PlaceOrderReq(BaseModel):
    trading_symbol: str
    transaction_type: str  # BUY | SELL
    quantity: int = Field(gt=0)
    order_type: str = "MARKET"  # MARKET | LIMIT | SL | SL-M
    price: float = 0.0
    trigger_price: Optional[float] = None
    product: str = "MIS"  # MIS | NRML | CNC
    intent: Optional[str] = None
    reason: str = "Manual trader order"
    client_order_id: Optional[str] = None
    confirm_live: bool = False
    stop_loss: Optional[float] = None
    target_price: Optional[float] = None


@router.get("/order-preview")
def preview_order(
    trading_symbol: str = Query(...),
    transaction_type: str = Query("BUY"),
    quantity: int = Query(1, ge=0),
    order_type: str = Query("MARKET"),
    price: float = Query(0.0),
    product: str = Query("MIS"),
    intent: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mode = get_user_mode(db, current_user.id)
    live = is_live_mode(mode)
    tx_type = transaction_type.upper()
    derived_intent = intent or ("OPEN_LONG" if tx_type == "BUY" else "CLOSE_LONG")
    inst = db.query(Instrument).filter(Instrument.trading_symbol == trading_symbol, Instrument.is_active == True).first()
    quote = market_data_engine.get_quote(trading_symbol)
    ltp = float(price) if (price and price > 0) else float((quote or {}).get("ltp", 100.0))

    cfg = risk_engine.get_or_create_config(db, current_user.id)
    if live:
        broker = risk_engine.get_active_live_broker(db, current_user.id)
        avail_funds = float((broker.account_funds_json or {}).get("available_margin", 0.0)) if broker else 0.0
        brokerage = Decimal("20")
    else:
        acct = order_engine.get_or_create_paper_account(db, current_user.id)
        avail_funds = float(acct.available_balance)
        brokerage = acct.brokerage_per_order

    lot_size = inst.lot_size if inst else 1
    cap_bound = min(float(cfg.max_capital_exposure), max(0.0, avail_funds))
    max_qty = math.floor(cap_bound / max(ltp, 0.05) / max(lot_size, 1)) * max(lot_size, 1)
    max_qty = min(int(max_qty), int(cfg.max_position_qty))

    estimated_value = round(ltp * quantity, 2)
    margin_required = round(estimated_value if (tx_type == "BUY" or derived_intent == "CLOSE_LONG") else estimated_value * 3.0, 2)
    is_opt = inst is not None and inst.instrument_type in ("CE", "PE")
    est_charges = float(order_engine._calculate_charges(Decimal(str(estimated_value)), tx_type, is_opt, brokerage))

    if mode in ("OBSERVATION", "SIGNAL"):
        return {
            "estimated_value": estimated_value,
            "estimated_charges": est_charges,
            "margin_required": margin_required,
            "within_limits": False,
            "blockers": [f"Cannot submit orders in {mode} mode. Switch to PAPER or authorized LIVE mode."],
            "max_qty": max_qty,
            "lot_size": lot_size,
            "ltp": ltp,
            "product": product.upper(),
            "trading_mode": mode,
            "max_capital_exposure": float(cfg.max_capital_exposure),
            "available_funds": avail_funds,
        }

    decision = risk_engine.evaluate_order_risk(
        db=db,
        user_id=current_user.id,
        trading_symbol=trading_symbol,
        transaction_type=tx_type,
        intent=derived_intent,
        quantity=quantity,
        expected_price=Decimal(str(ltp)),
        execution_mode=mode,
        is_automated=False,
    )
    return {
        "estimated_value": estimated_value,
        "estimated_charges": est_charges,
        "margin_required": margin_required,
        "within_limits": decision.allowed,
        "blockers": decision.checks_failed,
        "max_qty": max_qty,
        "lot_size": lot_size,
        "ltp": ltp,
        "product": product.upper(),
        "trading_mode": mode,
        "max_capital_exposure": float(cfg.max_capital_exposure),
        "available_funds": avail_funds,
    }


@router.post("/orders")
def place_order(req: PlaceOrderReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mode = get_user_mode(db, current_user.id)
    if mode in ("OBSERVATION", "SIGNAL"):
        raise HTTPException(status_code=400, detail=f"Cannot submit orders in {mode} mode. Switch to PAPER or authorized LIVE mode.")
    if is_live_mode(mode) and not req.confirm_live:
        raise HTTPException(status_code=400, detail="Explicit live order review & confirmation required.")
    order = order_engine.submit_order(
        db=db,
        user_id=current_user.id,
        trading_symbol=req.trading_symbol,
        transaction_type=req.transaction_type,
        quantity=req.quantity,
        execution_mode=mode,
        order_type=req.order_type,
        price=req.price,
        trigger_price=req.trigger_price,
        product=req.product,
        intent=req.intent,
        reason=req.reason,
        client_order_id=req.client_order_id,
        is_automated=False,
        stop_loss_override=req.stop_loss,
        target_price_override=req.target_price,
    )
    return {
        "id": order.id,
        "client_order_id": order.client_order_id,
        "broker_order_id": order.broker_order_id,
        "exchange_order_id": order.exchange_order_id,
        "algo_id": order.algo_id,
        "trading_symbol": order.trading_symbol,
        "exchange": order.exchange,
        "transaction_type": order.transaction_type,
        "intent": order.intent,
        "order_type": order.order_type,
        "product": order.product,
        "quantity": order.quantity,
        "filled_quantity": order.filled_quantity,
        "price": float(order.price),
        "trigger_price": float(order.trigger_price) if order.trigger_price is not None else None,
        "average_fill_price": float(order.average_fill_price) if order.average_fill_price else None,
        "status": order.status,
        "rejection_reason": order.rejection_reason,
        "execution_mode": order.execution_mode,
        "is_simulated": order.is_simulated,
        "created_at": to_ist(order.created_at).isoformat() if order.created_at else None,
    }


@router.get("/orders")
def list_orders(limit: int = 100, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mode = get_user_mode(db, current_user.id)
    effective_mode = effective_execution_bucket(mode)
    rows = (
        db.query(Order)
        .filter(Order.user_id == current_user.id, Order.execution_mode == effective_mode)
        .order_by(Order.created_at.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": o.id,
            "client_order_id": o.client_order_id,
            "broker_order_id": o.broker_order_id,
            "exchange_order_id": o.exchange_order_id,
            "algo_id": o.algo_id,
            "trading_symbol": o.trading_symbol,
            "exchange": o.exchange,
            "transaction_type": o.transaction_type,
            "intent": o.intent,
            "order_type": o.order_type,
            "product": o.product,
            "quantity": o.quantity,
            "filled_quantity": o.filled_quantity,
            "price": float(o.price),
            "trigger_price": float(o.trigger_price) if o.trigger_price is not None else None,
            "average_fill_price": float(o.average_fill_price) if o.average_fill_price else None,
            "status": o.status,
            "rejection_reason": o.rejection_reason,
            "reason": o.reason,
            "execution_mode": o.execution_mode,
            "is_simulated": o.is_simulated,
            "created_at": to_ist(o.created_at).isoformat() if o.created_at else None,
        }
        for o in rows
    ]


class ModifyOrderReq(BaseModel):
    price: Optional[float] = None
    trigger_price: Optional[float] = None
    quantity: Optional[int] = Field(default=None, gt=0)


@router.patch("/orders/{order_id}")
def modify_order(order_id: int, req: ModifyOrderReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        o = order_engine.modify_order(db, current_user.id, order_id, price=req.price, trigger_price=req.trigger_price, quantity=req.quantity)
        return {
            "id": o.id,
            "status": o.status,
            "price": float(o.price),
            "trigger_price": float(o.trigger_price) if o.trigger_price is not None else None,
            "quantity": o.quantity,
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        o = order_engine.cancel_order_by_id(db, current_user.id, order_id)
        return {"id": o.id, "status": o.status}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/positions/{position_id}/close")
def close_position(
    position_id: int,
    confirm: bool = True,
    quantity: Optional[int] = Query(default=None, gt=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pos = db.query(Position).filter(Position.id == position_id, Position.user_id == current_user.id, Position.status == "OPEN").first()
    if not pos:
        raise HTTPException(status_code=404, detail="Open position not found.")
    if pos.execution_mode == "LIVE" and not confirm:
        raise HTTPException(status_code=400, detail="Explicit confirmation required to close a LIVE position.")
    exit_qty = min(pos.quantity, quantity) if quantity else pos.quantity
    order = order_engine.submit_order(
        db=db,
        user_id=current_user.id,
        trading_symbol=pos.trading_symbol,
        transaction_type="SELL" if pos.side == "LONG" else "BUY",
        quantity=exit_qty,
        execution_mode=pos.execution_mode,
        order_type="MARKET",
        intent="CLOSE_LONG" if pos.side == "LONG" else "CLOSE_SHORT",
        strategy_id=pos.strategy_id,
        strategy_name=pos.strategy_name,
        reason="Partial manual exit" if exit_qty < pos.quantity else "Manual position exit",
        is_automated=False,
    )
    return {"order_id": order.id, "status": order.status, "closed_quantity": exit_qty}


class ModifyPositionReq(BaseModel):
    stop_loss: Optional[float] = None
    target_price: Optional[float] = None
    trailing_sl_enabled: Optional[bool] = None


@router.patch("/positions/{position_id}")
def modify_position(position_id: int, req: ModifyPositionReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pos = db.query(Position).filter(Position.id == position_id, Position.user_id == current_user.id, Position.status == "OPEN").first()
    if not pos:
        raise HTTPException(status_code=404, detail="Open position not found.")

    entry = float(pos.entry_price)
    if req.stop_loss is not None:
        sl = float(req.stop_loss)
        if pos.side == "LONG":
            lo, hi = round(entry * 0.10, 2), round(entry * 0.99, 2)
            if sl < lo or sl > hi:
                raise HTTPException(
                    status_code=400,
                    detail=f"Stop-loss ₹{sl} for LONG position must be within 0.1x-0.99x of entry ₹{entry} ([₹{lo}, ₹{hi}]).",
                )
        else:
            lo, hi = round(entry * 1.01, 2), round(entry * 3.00, 2)
            if sl < lo or sl > hi:
                raise HTTPException(
                    status_code=400,
                    detail=f"Stop-loss ₹{sl} for SHORT position must be within 1.01x-3.00x of entry ₹{entry} ([₹{lo}, ₹{hi}]).",
                )
        pos.stop_loss = Decimal(str(sl))
    if req.target_price is not None:
        tgt = float(req.target_price)
        if pos.side == "LONG" and tgt <= entry:
            raise HTTPException(
                status_code=400,
                detail=f"Target price ₹{tgt} for LONG position must be strictly above entry ₹{entry}.",
            )
        if pos.side == "SHORT" and tgt >= entry:
            raise HTTPException(
                status_code=400,
                detail=f"Target price ₹{tgt} for SHORT position must be strictly below entry ₹{entry}.",
            )
        pos.target_price = Decimal(str(tgt))
    if req.trailing_sl_enabled is not None:
        pos.trailing_sl_enabled = req.trailing_sl_enabled
    db.add(AuditLog(user_id=current_user.id, action="POSITION_MODIFIED", resource=pos.trading_symbol, details_json=req.model_dump()))
    db.commit()
    return {"id": pos.id, "stop_loss": float(pos.stop_loss or 0), "target_price": float(pos.target_price or 0)}


@router.post("/reconcile")
def reconcile_active_live_broker(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conn = risk_engine.get_active_live_broker(db, current_user.id)
    if not conn:
        raise HTTPException(status_code=400, detail="No active live broker connection to reconcile.")
    return order_engine.reconcile_live_orders(db, current_user.id, conn)


@router.post("/emergency/pause")
def emergency_pause(paused: bool = True, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cfg = risk_engine.get_or_create_config(db, current_user.id)
    cfg.automation_paused = paused
    db.add(AuditLog(user_id=current_user.id, action="EMERGENCY_PAUSE", resource="risk", details_json={"paused": paused}))
    db.commit()
    return {"automation_paused": cfg.automation_paused}


@router.post("/emergency/disable-entries")
def emergency_disable_entries(disabled: bool = True, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cfg = risk_engine.get_or_create_config(db, current_user.id)
    cfg.new_entries_disabled = disabled
    db.commit()
    return {"new_entries_disabled": cfg.new_entries_disabled}


@router.post("/emergency/cancel-all")
def emergency_cancel_all(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mode = effective_execution_bucket(get_user_mode(db, current_user.id))
    cnt = order_engine.cancel_pending_orders(db, current_user.id, mode)
    return {"cancelled_count": cnt}


@router.post("/emergency/disable-all-strategies")
def emergency_disable_strategies(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(Strategy).filter(Strategy.user_id == current_user.id).update({"is_enabled": False})
    db.commit()
    return {"all_strategies_disabled": True}


@router.post("/emergency/exit-all")
def emergency_exit_all(confirm: bool = False, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not confirm:
        raise HTTPException(status_code=400, detail="Explicit confirmation required to exit all positions.")
    mode = effective_execution_bucket(get_user_mode(db, current_user.id))
    open_pos = db.query(Position).filter(Position.user_id == current_user.id, Position.execution_mode == mode, Position.status == "OPEN").all()
    closed = 0
    for pos in open_pos:
        order = order_engine.submit_order(
            db=db,
            user_id=current_user.id,
            trading_symbol=pos.trading_symbol,
            transaction_type="SELL" if pos.side == "LONG" else "BUY",
            quantity=pos.quantity,
            execution_mode=pos.execution_mode,
            order_type="MARKET",
            intent="CLOSE_LONG" if pos.side == "LONG" else "CLOSE_SHORT",
            strategy_id=pos.strategy_id,
            strategy_name=pos.strategy_name,
            reason="Emergency Exit All Positions",
            is_automated=False,
        )
        if order.status == "FULLY_FILLED":
            closed += 1
    return {"exited_positions": closed}


@router.get("/worker/status")
def worker_status(db: Session = Depends(get_db)):
    snap = trading_worker.status_snapshot()
    last_cron = (
        db.query(SystemEvent)
        .filter(SystemEvent.service_name == "cron_tick")
        .order_by(SystemEvent.created_at.desc())
        .first()
    )
    runs_on_cron = bool(os.getenv("VERCEL")) and bool(settings.CRON_SECRET)
    last_cron_ist = to_ist(last_cron.created_at).isoformat() if (last_cron and last_cron.created_at) else None
    if last_cron and not snap["running"]:
        runs_on_cron = True
    snap["runs_on_cron"] = runs_on_cron
    snap["last_cron_ist"] = last_cron_ist
    snap["last_tick_ist"] = market_data_engine.last_tick_ist
    return snap
