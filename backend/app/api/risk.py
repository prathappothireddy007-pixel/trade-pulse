from decimal import Decimal
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.engines.risk_engine import risk_engine
from app.models.analytics import AuditLog, BrokerConnection
from app.models.user import User

router = APIRouter(prefix="/api/risk", tags=["Risk Management"])
settings = get_settings()


@router.get("/config")
def get_risk_config(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    c = risk_engine.get_or_create_config(db, current_user.id)
    return {
        "is_configured_for_live": c.is_configured_for_live,
        "automation_paused": c.automation_paused,
        "new_entries_disabled": c.new_entries_disabled,
        "allow_uncovered_short_options": c.allow_uncovered_short_options,
        "stop_loss_type": c.stop_loss_type,
        "stop_loss_value": float(c.stop_loss_value),
        "target_value": float(c.target_value),
        "trailing_sl_enabled": c.trailing_sl_enabled,
        "trailing_sl_pct": float(c.trailing_sl_pct),
        "max_daily_loss": float(c.max_daily_loss),
        "max_capital_exposure": float(c.max_capital_exposure),
        "max_loss_per_trade": float(c.max_loss_per_trade),
        "max_position_qty": c.max_position_qty,
        "max_simultaneous_positions": c.max_simultaneous_positions,
        "max_daily_trades": c.max_daily_trades,
        "max_orders_per_minute": c.max_orders_per_minute,
        "consecutive_loss_limit": c.consecutive_loss_limit,
        "cooldown_minutes": c.cooldown_minutes,
        "min_account_balance": float(c.min_account_balance),
        "max_slippage_pct": float(c.max_slippage_pct),
        "min_option_volume": c.min_option_volume,
        "min_option_oi": c.min_option_oi,
        "max_bid_ask_spread_pct": float(c.max_bid_ask_spread_pct),
        "max_data_age_seconds": c.max_data_age_seconds,
        "block_expiry_day_new_entries": c.block_expiry_day_new_entries,
        "allowed_start_time": c.allowed_start_time,
        "allowed_end_time": c.allowed_end_time,
        "cooldown_until": c.cooldown_until.isoformat() if c.cooldown_until else None,
        "stop_loss_disclaimer": "Stop-loss orders may not execute at the exact trigger price due to market gaps, low liquidity, or exchange halts.",
    }


class RiskUpdateReq(BaseModel):
    is_configured_for_live: bool = False
    allow_uncovered_short_options: bool = False
    stop_loss_type: str = "PERCENTAGE"
    stop_loss_value: float = 15.0
    target_value: float = 30.0
    trailing_sl_enabled: bool = True
    trailing_sl_pct: float = 10.0
    max_daily_loss: float = 25000.0
    max_capital_exposure: float = 500000.0
    max_loss_per_trade: float = 10000.0
    max_position_qty: int = 1500
    max_simultaneous_positions: int = 5
    max_daily_trades: int = 20
    max_orders_per_minute: int = 10
    consecutive_loss_limit: int = 4
    cooldown_minutes: int = 15
    min_account_balance: float = 50000.0
    max_slippage_pct: float = 1.5
    min_option_volume: int = 100
    min_option_oi: int = 500
    max_bid_ask_spread_pct: float = 2.5
    max_data_age_seconds: int = 30
    block_expiry_day_new_entries: bool = False
    allowed_start_time: str = "09:20"
    allowed_end_time: str = "15:15"


@router.put("/config")
def update_risk_config(req: RiskUpdateReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    c = risk_engine.get_or_create_config(db, current_user.id)
    for field, val in req.model_dump().items():
        current_attr = getattr(c, field)
        if isinstance(current_attr, Decimal):
            setattr(c, field, Decimal(str(val)))
        else:
            setattr(c, field, val)
    db.add(AuditLog(user_id=current_user.id, action="RISK_CONFIG_UPDATED", resource="risk", details_json=req.model_dump()))
    db.commit()
    return get_risk_config(current_user, db)


@router.post("/reset-cooldown")
def reset_cooldown(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    c = risk_engine.get_or_create_config(db, current_user.id)
    c.cooldown_until = None
    db.commit()
    return {"cooldown_cleared": True}


@router.get("/live-readiness")
def live_readiness(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    c = risk_engine.get_or_create_config(db, current_user.id)
    live_broker = db.query(BrokerConnection).filter(
        BrokerConnection.user_id == current_user.id,
        BrokerConnection.broker_name != "SIMULATED",
        BrokerConnection.is_enabled == True,
        BrokerConnection.status == "CONNECTED",
    ).first()
    checks = [
        {"label": "Server ALLOW_LIVE_TRADING enabled", "passed": settings.ALLOW_LIVE_TRADING},
        {"label": "Risk limits explicitly confirmed", "passed": c.is_configured_for_live},
        {"label": "Authorized live broker connected", "passed": live_broker is not None},
        {"label": "SEBI retail algo compliance verified", "passed": bool(live_broker and live_broker.sebi_compliance_verified)},
    ]
    return {"ready_for_live": all(ch["passed"] for ch in checks), "checks": checks}
