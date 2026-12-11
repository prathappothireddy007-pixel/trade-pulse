from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.market_hours import to_ist
from app.core.security import sanitize_text
from app.engines.market_data import market_data_engine
from app.engines.strategy_engine import evaluate_strategy_on_candles, validate_strategy_config
from app.models.analytics import AuditLog
from app.models.strategy import Strategy, StrategyCondition, StrategyVersion, TradingSignal
from app.models.user import User

router = APIRouter(prefix="/api/strategies", tags=["Strategies & Signals"])


def _serialize_strategy(s: Strategy) -> dict[str, Any]:
    return {
        "id": s.id,
        "name": s.name,
        "description": s.description,
        "template_key": s.template_key,
        "is_template": s.is_template,
        "is_enabled": s.is_enabled,
        "exchange": s.exchange,
        "underlying_symbol": s.underlying_symbol,
        "timeframe": s.timeframe,
        "trade_direction": s.trade_direction,
        "evaluate_intrabar": s.evaluate_intrabar,
        "active_version": s.active_version,
        "updated_at": to_ist(s.updated_at).isoformat() if s.updated_at else None,
        "conditions": [
            {
                "id": c.id,
                "group_type": c.group_type,
                "logic_operator": c.logic_operator,
                "left_operand_json": c.left_operand_json,
                "operator": c.operator,
                "right_operand_json": c.right_operand_json,
                "sort_order": c.sort_order,
            }
            for c in s.conditions
        ],
        "versions": [
            {
                "version_number": v.version_number,
                "change_note": v.change_note,
                "created_at": to_ist(v.created_at).isoformat() if v.created_at else None,
            }
            for v in s.versions[:10]
        ],
    }


@router.get("")
def list_strategies(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Strategy).filter(Strategy.user_id == current_user.id).order_by(Strategy.is_template.asc(), Strategy.id.desc()).all()
    return [_serialize_strategy(s) for s in rows]


class StrategyUpsertReq(BaseModel):
    name: str
    description: str = ""
    exchange: str = "NSE"
    underlying_symbol: str = "NIFTY 50"
    timeframe: str = "5m"
    trade_direction: str = "BUY_CE"
    evaluate_intrabar: bool = False
    conditions: list[dict[str, Any]]
    change_note: str = "Updated strategy configuration"


@router.post("")
def create_strategy(req: StrategyUpsertReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    errors = validate_strategy_config(req.name, req.conditions)
    if errors:
        raise HTTPException(status_code=400, detail="; ".join(errors))

    s = Strategy(
        user_id=current_user.id,
        name=sanitize_text(req.name),
        description=sanitize_text(req.description),
        is_template=False,
        is_enabled=False,
        exchange=req.exchange.upper(),
        underlying_symbol=req.underlying_symbol,
        timeframe=req.timeframe,
        trade_direction=req.trade_direction.upper(),
        evaluate_intrabar=req.evaluate_intrabar,
        active_version=1,
    )
    db.add(s)
    db.flush()
    for idx, c in enumerate(req.conditions):
        db.add(StrategyCondition(
            strategy_id=s.id,
            group_type=c.get("group_type", "ENTRY"),
            logic_operator=c.get("logic_operator", "AND"),
            left_operand_json=c["left_operand_json"],
            operator=c["operator"],
            right_operand_json=c.get("right_operand_json") or {},
            sort_order=idx,
        ))
    db.add(StrategyVersion(strategy_id=s.id, version_number=1, config_json=req.model_dump(), change_note="Created strategy"))
    db.commit()
    db.refresh(s)
    return _serialize_strategy(s)


@router.put("/{strategy_id}")
def update_strategy(strategy_id: int, req: StrategyUpsertReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.query(Strategy).filter(Strategy.id == strategy_id, Strategy.user_id == current_user.id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Strategy not found.")
    errors = validate_strategy_config(req.name, req.conditions)
    if errors:
        raise HTTPException(status_code=400, detail="; ".join(errors))

    s.name = sanitize_text(req.name)
    s.description = sanitize_text(req.description)
    s.exchange = req.exchange.upper()
    s.underlying_symbol = req.underlying_symbol
    s.timeframe = req.timeframe
    s.trade_direction = req.trade_direction.upper()
    s.evaluate_intrabar = req.evaluate_intrabar
    s.active_version += 1

    db.query(StrategyCondition).filter(StrategyCondition.strategy_id == s.id).delete()
    for idx, c in enumerate(req.conditions):
        db.add(StrategyCondition(
            strategy_id=s.id,
            group_type=c.get("group_type", "ENTRY"),
            logic_operator=c.get("logic_operator", "AND"),
            left_operand_json=c["left_operand_json"],
            operator=c["operator"],
            right_operand_json=c.get("right_operand_json") or {},
            sort_order=idx,
        ))
    db.add(StrategyVersion(strategy_id=s.id, version_number=s.active_version, config_json=req.model_dump(), change_note=sanitize_text(req.change_note)))
    db.commit()
    db.refresh(s)
    return _serialize_strategy(s)


@router.post("/{strategy_id}/duplicate")
def duplicate_strategy(strategy_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    src = db.query(Strategy).filter(Strategy.id == strategy_id, Strategy.user_id == current_user.id).first()
    if not src:
        raise HTTPException(status_code=404, detail="Strategy not found.")
    copy = Strategy(
        user_id=current_user.id,
        name=f"{src.name} (Copy)",
        description=src.description,
        is_template=False,
        is_enabled=False,
        exchange=src.exchange,
        underlying_symbol=src.underlying_symbol,
        timeframe=src.timeframe,
        trade_direction=src.trade_direction,
        evaluate_intrabar=src.evaluate_intrabar,
        active_version=1,
    )
    db.add(copy)
    db.flush()
    for c in src.conditions:
        db.add(StrategyCondition(
            strategy_id=copy.id,
            group_type=c.group_type,
            logic_operator=c.logic_operator,
            left_operand_json=c.left_operand_json,
            operator=c.operator,
            right_operand_json=c.right_operand_json,
            sort_order=c.sort_order,
        ))
    db.add(StrategyVersion(strategy_id=copy.id, version_number=1, config_json={"duplicated_from": src.id}, change_note=f"Duplicated from #{src.id}"))
    db.commit()
    db.refresh(copy)
    return _serialize_strategy(copy)


@router.post("/{strategy_id}/toggle")
def toggle_strategy(strategy_id: int, enabled: bool, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.query(Strategy).filter(Strategy.id == strategy_id, Strategy.user_id == current_user.id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Strategy not found.")
    s.is_enabled = enabled
    db.add(AuditLog(user_id=current_user.id, action="STRATEGY_TOGGLE", resource=s.name, details_json={"enabled": enabled}))
    db.commit()
    return {"id": s.id, "is_enabled": s.is_enabled}


@router.delete("/{strategy_id}")
def delete_strategy(strategy_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.query(Strategy).filter(Strategy.id == strategy_id, Strategy.user_id == current_user.id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Strategy not found.")
    db.delete(s)
    db.commit()
    return {"deleted": True}


@router.post("/{strategy_id}/evaluate")
def dry_run_evaluate(strategy_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.query(Strategy).filter(Strategy.id == strategy_id, Strategy.user_id == current_user.id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Strategy not found.")
    candles = market_data_engine.get_candles(db, s.underlying_symbol, s.timeframe, 150)
    conds = [
        {
            "group_type": c.group_type,
            "logic_operator": c.logic_operator,
            "left_operand_json": c.left_operand_json,
            "operator": c.operator,
            "right_operand_json": c.right_operand_json,
        }
        for c in s.conditions
    ]
    sig = evaluate_strategy_on_candles(s.name, s.trade_direction, conds, candles, s.evaluate_intrabar)
    return {"strategy_id": s.id, "underlying_symbol": s.underlying_symbol, "signal": sig}


@router.get("/signals")
def list_signals(limit: int = 50, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(TradingSignal)
        .filter(TradingSignal.user_id == current_user.id)
        .order_by(TradingSignal.created_at.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": r.id,
            "strategy_id": r.strategy_id,
            "trading_symbol": r.trading_symbol,
            "underlying_symbol": r.underlying_symbol,
            "timeframe": r.timeframe,
            "action": r.action,
            "signal_price": float(r.signal_price),
            "reason": r.reason,
            "indicators_snapshot": r.indicators_snapshot_json,
            "status": r.status,
            "block_reason": r.block_reason,
            "execution_mode": r.execution_mode,
            "candle_start_time": to_ist(r.candle_start_time).isoformat() if r.candle_start_time else None,
            "created_at": to_ist(r.created_at).isoformat() if r.created_at else None,
        }
        for r in rows
    ]
