from decimal import Decimal
import math
import os
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_user_mode
from app.core.config import get_settings
from app.core.market_hours import to_ist
from app.core.database import get_db
from app.engines.market_data import market_data_engine
from app.engines.order_engine import order_engine
from app.engines.risk_engine import risk_engine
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


class ModeChangeReq(BaseModel):
    trading_mode: str  # OBSERVATION | SIGNAL | PAPER | LIVE
    confirm_live_acknowledgment: bool = False


@router.post("/mode")
def set_mode(req: ModeChangeReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mode = req.trading_mode.upper()
    if mode not in ("OBSERVATION", "SIGNAL", "PAPER", "LIVE"):
        raise HTTPException(status_code=400, detail="Invalid trading mode.")
    if mode == "LIVE":
        if not settings.ALLOW_LIVE_TRADING:
            raise HTTPException(status_code=403, detail="LIVE mode is disabled in server configuration (ALLOW_LIVE_TRADING=false).")
        if not req.confirm_live_acknowledgment:
            raise HTTPException(status_code=400, detail="Explicit confirmation required to enter LIVE mode.")
        cfg = risk_engine.get_or_create_config(db, current_user.id)
        if not cfg.is_configured_for_live:
            raise HTTPException(status_code=403, detail="Risk limits must be explicitly confirmed before enabling LIVE mode.")
        broker = db.query(BrokerConnection).filter(
            BrokerConnection.user_id == current_user.id,
            BrokerConnection.is_enabled == True,
            BrokerConnection.sebi_compliance_verified == True,
            BrokerConnection.status == "CONNECTED",
        ).first()
        if not broker:
            raise HTTPException(status_code=403, detail="A verified, SEBI-compliant live broker connection is required before enabling LIVE mode.")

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
    # Close any open paper positions cleanly before resetting virtual balance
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
    intent: Optional[str] = None
    reason: str = "Manual trader order"
    client_order_id: Optional[str] = None
    confirm_live: bool = False


@router.get("/order-preview")
def preview_order(
    trading_symbol: str = Query(...),
    transaction_type: str = Query("BUY"),
    quantity: int = Query(1, ge=0),
    order_type: str = Query("MARKET"),
    price: float = Query(0.0),
    intent: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mode = get_user_mode(db, current_user.id)
    tx_type = transaction_type.upper()
    derived_intent = intent or ("OPEN_LONG" if tx_type == "BUY" else "CLOSE_LONG")
    inst = db.query(Instrument).filter(Instrument.trading_symbol == trading_symbol, Instrument.is_active == True).first()
    quote = market_data_engine.get_quote(trading_symbol)
    ltp = float(price) if (price and price > 0) else float((quote or {}).get("ltp", 100.0))

    cfg = risk_engine.get_or_create_config(db, current_user.id)
    acct = order_engine.get_or_create_paper_account(db, current_user.id)
    lot_size = inst.lot_size if inst else 1
    cap_bound = min(float(cfg.max_capital_exposure), float(acct.available_balance))
    max_qty = math.floor(cap_bound / max(ltp, 0.05) / max(lot_size, 1)) * max(lot_size, 1)
    max_qty = min(int(max_qty), int(cfg.max_position_qty))

    estimated_value = round(ltp * quantity, 2)
    margin_required = round(estimated_value if tx_type == "BUY" else estimated_value * 3.0, 2)

    if mode in ("OBSERVATION", "SIGNAL"):
        return {
            "estimated_value": estimated_value,
            "margin_required": margin_required,
            "within_limits": False,
            "blockers": [f"Cannot submit orders in {mode} mode. Switch to PAPER or authorized LIVE mode."],
            "max_qty": max_qty,
            "lot_size": lot_size,
            "ltp": ltp,
            "max_capital_exposure": float(cfg.max_capital_exposure),
            "available_funds": float(acct.available_balance),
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
        "margin_required": margin_required,
        "within_limits": decision.allowed,
        "blockers": decision.checks_failed,
        "max_qty": max_qty,
        "lot_size": lot_size,
        "ltp": ltp,
        "max_capital_exposure": float(cfg.max_capital_exposure),
        "available_funds": float(acct.available_balance),
    }


@router.post("/orders")
def place_order(req: PlaceOrderReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mode = get_user_mode(db, current_user.id)
    if mode in ("OBSERVATION", "SIGNAL"):
        raise HTTPException(status_code=400, detail=f"Cannot submit orders in {mode} mode. Switch to PAPER or authorized LIVE mode.")
    if mode == "LIVE" and not req.confirm_live:
        raise HTTPException(status_code=400, detail="Explicit live order confirmation required.")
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
        intent=req.intent,
        reason=req.reason,
        client_order_id=req.client_order_id,
        is_automated=False,
    )
    return {
        "id": order.id,
        "client_order_id": order.client_order_id,
        "broker_order_id": order.broker_order_id,
        "trading_symbol": order.trading_symbol,
        "transaction_type": order.transaction_type,
        "intent": order.intent,
        "order_type": order.order_type,
        "quantity": order.quantity,
        "filled_quantity": order.filled_quantity,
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
    effective_mode = "LIVE" if mode == "LIVE" else "PAPER"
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
            "trading_symbol": o.trading_symbol,
            "exchange": o.exchange,
            "transaction_type": o.transaction_type,
            "intent": o.intent,
            "order_type": o.order_type,
            "quantity": o.quantity,
            "filled_quantity": o.filled_quantity,
            "price": float(o.price),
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


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    o = db.query(Order).filter(Order.id == order_id, Order.user_id == current_user.id).first()
    if not o:
        raise HTTPException(status_code=404, detail="Order not found.")
    if o.status in ("FULLY_FILLED", "CANCELLED", "REJECTED"):
        raise HTTPException(status_code=400, detail=f"Cannot cancel order in state {o.status}.")
    o.status = "CANCELLED"
    db.commit()
    return {"id": o.id, "status": o.status}


@router.post("/positions/{position_id}/close")
def close_position(position_id: int, confirm: bool = True, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pos = db.query(Position).filter(Position.id == position_id, Position.user_id == current_user.id, Position.status == "OPEN").first()
    if not pos:
        raise HTTPException(status_code=404, detail="Open position not found.")
    if pos.execution_mode == "LIVE" and not confirm:
        raise HTTPException(status_code=400, detail="Explicit confirmation required to close a LIVE position.")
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
        reason="Manual position exit",
        is_automated=False,
    )
    return {"order_id": order.id, "status": order.status}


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
            lo, hi = round(entry * 1.01, 2), round(entry * 2.00, 2)
            if sl < lo or sl > hi:
                raise HTTPException(
                    status_code=400,
                    detail=f"Stop-loss ₹{sl} for SHORT position must be within 1.01x-2.0x of entry ₹{entry} ([₹{lo}, ₹{hi}]).",
                )
        pos.stop_loss = Decimal(str(req.stop_loss))

    if req.target_price is not None:
        tgt = float(req.target_price)
        if pos.side == "LONG" and tgt <= entry:
            raise HTTPException(status_code=400, detail=f"Target ₹{tgt} for LONG position must be strictly above entry ₹{entry}.")
        if pos.side == "SHORT" and tgt >= entry:
            raise HTTPException(status_code=400, detail=f"Target ₹{tgt} for SHORT position must be strictly below entry ₹{entry}.")
        pos.target_price = Decimal(str(req.target_price))

    if req.trailing_sl_enabled is not None:
        pos.trailing_sl_enabled = req.trailing_sl_enabled
    db.commit()
    return {"id": pos.id, "stop_loss": float(pos.stop_loss or 0), "target_price": float(pos.target_price or 0)}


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
    mode = "LIVE" if get_user_mode(db, current_user.id) == "LIVE" else "PAPER"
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
    mode = "LIVE" if get_user_mode(db, current_user.id) == "LIVE" else "PAPER"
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
    return snap
