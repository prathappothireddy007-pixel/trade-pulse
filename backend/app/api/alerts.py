from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.market_hours import to_ist
from app.models.analytics import Alert, PriceAlertRule
from app.models.user import User

router = APIRouter(prefix="/api/alerts", tags=["Notifications & Price Alerts"])


@router.get("")
def list_alerts(limit: int = 50, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Alert).filter(Alert.user_id == current_user.id).order_by(Alert.created_at.desc()).limit(limit).all()
    return [
        {
            "id": a.id,
            "category": a.category,
            "severity": a.severity,
            "title": a.title,
            "message": a.message,
            "trading_symbol": a.trading_symbol,
            "execution_mode": a.execution_mode,
            "is_read": a.is_read,
            "created_at": to_ist(a.created_at).isoformat() if a.created_at else None,
        }
        for a in rows
    ]


@router.post("/{alert_id}/read")
def mark_read(alert_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    a = db.query(Alert).filter(Alert.id == alert_id, Alert.user_id == current_user.id).first()
    if a:
        a.is_read = True
        db.commit()
    return {"status": "ok"}


@router.post("/read-all")
def mark_all_read(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(Alert).filter(Alert.user_id == current_user.id, Alert.is_read == False).update({"is_read": True})
    db.commit()
    return {"status": "ok"}


@router.get("/price-rules")
def list_price_rules(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(PriceAlertRule).filter(PriceAlertRule.user_id == current_user.id).order_by(PriceAlertRule.id.desc()).all()
    return [
        {
            "id": r.id,
            "trading_symbol": r.trading_symbol,
            "condition": r.condition,
            "target_price": float(r.target_price),
            "is_active": r.is_active,
            "triggered_at": to_ist(r.triggered_at).isoformat() if r.triggered_at else None,
        }
        for r in rows
    ]


class PriceRuleReq(BaseModel):
    trading_symbol: str
    condition: str  # ABOVE | BELOW
    target_price: float


@router.post("/price-rules")
def create_price_rule(req: PriceRuleReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if req.condition.upper() not in ("ABOVE", "BELOW"):
        raise HTTPException(status_code=400, detail="Condition must be ABOVE or BELOW.")
    row = PriceAlertRule(
        user_id=current_user.id,
        trading_symbol=req.trading_symbol,
        condition=req.condition.upper(),
        target_price=Decimal(str(req.target_price)),
        is_active=True,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": row.id}


@router.delete("/price-rules/{rule_id}")
def delete_price_rule(rule_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(PriceAlertRule).filter(PriceAlertRule.id == rule_id, PriceAlertRule.user_id == current_user.id).delete()
    db.commit()
    return {"deleted": True}
