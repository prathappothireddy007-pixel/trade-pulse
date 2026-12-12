from typing import Any, Optional
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_user_mode
from app.core.config import get_settings
from app.core.database import get_db
from app.core.market_hours import to_ist
from app.core.redis_bus import bus
from app.core.security import SecretVault
from app.engines.assistant_engine import generate_assistant_analysis
from app.engines.market_data import market_data_engine
from app.models.analytics import AuditLog, BrokerConnection
from app.models.user import User, UserPreference
from app.workers.trading_worker import trading_worker

router = APIRouter(prefix="/api/settings", tags=["Settings, Health & Assistant"])
vault = SecretVault()


@router.get("/preferences")
def get_preferences(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pref = db.query(UserPreference).filter(UserPreference.user_id == current_user.id).first()
    if not pref:
        pref = UserPreference(user_id=current_user.id)
        db.add(pref)
        db.commit()
        db.refresh(pref)
    notif_safe = {k: v for k, v in (pref.notification_preferences_json or {}).items() if not k.endswith("_enc")}
    notif_safe["telegram_configured"] = bool((pref.notification_preferences_json or {}).get("telegram_bot_token_enc"))
    return {
        "default_symbol": pref.default_symbol,
        "default_timeframe": pref.default_timeframe,
        "default_chart_type": pref.default_chart_type,
        "theme": pref.theme,
        "language": pref.language,
        "font_size": pref.font_size,
        "high_contrast": pref.high_contrast,
        "sidebar_collapsed": pref.sidebar_collapsed,
        "trading_mode": pref.trading_mode,
        "chart_preferences": pref.chart_preferences_json,
        "notification_preferences": notif_safe,
    }


class PreferencesUpdateReq(BaseModel):
    default_symbol: Optional[str] = None
    default_timeframe: Optional[str] = None
    default_chart_type: Optional[str] = None
    theme: Optional[str] = None
    language: Optional[str] = None
    font_size: Optional[str] = None
    high_contrast: Optional[bool] = None
    sidebar_collapsed: Optional[bool] = None
    chart_preferences: Optional[dict[str, Any]] = None
    notification_preferences: Optional[dict[str, Any]] = None
    telegram_bot_token: Optional[str] = None


@router.put("/preferences")
def update_preferences(req: PreferencesUpdateReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pref = db.query(UserPreference).filter(UserPreference.user_id == current_user.id).first()
    if not pref:
        pref = UserPreference(user_id=current_user.id)
        db.add(pref)
    for field in ("default_symbol", "default_timeframe", "default_chart_type", "theme", "language", "font_size", "high_contrast", "sidebar_collapsed"):
        val = getattr(req, field)
        if val is not None:
            setattr(pref, field, val)
    if req.chart_preferences is not None:
        pref.chart_preferences_json = req.chart_preferences
    if req.notification_preferences is not None:
        merged = dict(pref.notification_preferences_json or {})
        for k, v in req.notification_preferences.items():
            if not k.endswith("_enc"):
                merged[k] = v
        if req.telegram_bot_token:
            merged["telegram_bot_token_enc"] = vault.encrypt_str(req.telegram_bot_token)
        pref.notification_preferences_json = merged
    elif req.telegram_bot_token:
        merged = dict(pref.notification_preferences_json or {})
        merged["telegram_bot_token_enc"] = vault.encrypt_str(req.telegram_bot_token)
        pref.notification_preferences_json = merged

    db.commit()
    return get_preferences(current_user, db)


@router.get("/health")
def system_health(db: Session = Depends(get_db)):
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False
    worker = trading_worker.status_snapshot()
    return {
        "database": "HEALTHY" if db_ok else "OFFLINE",
        "market_data_service": "DISCONNECTED" if market_data_engine.is_interrupted() else "HEALTHY (HISTORICAL_REPLAY)",
        "strategy_engine": "HEALTHY" if worker["running"] else "IDLE",
        "order_engine": "HEALTHY",
        "notification_service": "HEALTHY",
        "broker_connection": "SIMULATED_PAPER_ACTIVE",
        "allow_live_trading": bool(get_settings().ALLOW_LIVE_TRADING),
        "message_bus": bus.backend_name,
        "worker": worker,
    }


class AssistantQueryReq(BaseModel):
    symbol: str = "NIFTY 50"
    question: str = ""


@router.post("/assistant")
def ask_assistant(req: AssistantQueryReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mode = get_user_mode(db, current_user.id)
    return generate_assistant_analysis(db, current_user.id, req.symbol, mode, req.question)


@router.get("/audit-logs")
def get_audit_logs(limit: int = 50, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(AuditLog).filter(AuditLog.user_id == current_user.id).order_by(AuditLog.created_at.desc()).limit(limit).all()
    return [
        {
            "id": r.id,
            "action": r.action,
            "resource": r.resource,
            "details": r.details_json,
            "ip_address": r.ip_address,
            "created_at": to_ist(r.created_at).isoformat() if r.created_at else None,
        }
        for r in rows
    ]
