from typing import Any
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.market_hours import now_ist
from app.core.security import SecretVault, mask_secret, sanitize_text
from app.engines.broker_adapter import SUPPORTED_BROKERS
from app.models.analytics import AuditLog, BrokerConnection
from app.models.user import User

router = APIRouter(prefix="/api/brokers", tags=["Broker Integration"])
vault = SecretVault()


@router.get("/supported")
def list_supported_brokers():
    return SUPPORTED_BROKERS


@router.get("/connections")
def list_connections(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(BrokerConnection).filter(BrokerConnection.user_id == current_user.id).all()
    return [
        {
            "id": r.id,
            "broker_name": r.broker_name,
            "display_name": r.display_name,
            "client_id_masked": mask_secret(r.client_id),
            "status": r.status,
            "is_enabled": r.is_enabled,
            "sebi_compliance_verified": r.sebi_compliance_verified,
            "static_ip_verified": r.static_ip_verified,
            "api_rate_limit_per_sec": r.api_rate_limit_per_sec,
            "notes": r.notes,
            "last_verified_at": r.last_verified_at.isoformat() if r.last_verified_at else None,
        }
        for r in rows
    ]


class ConnectBrokerReq(BaseModel):
    broker_name: str
    client_id: str
    credentials: dict[str, Any] = {}  # Encrypted via Fernet at rest, never returned to frontend
    sebi_compliance_verified: bool = False
    static_ip_verified: bool = False


@router.post("/connect")
def save_broker_connection(req: ConnectBrokerReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    bname = req.broker_name.upper()
    if bname not in SUPPORTED_BROKERS:
        raise HTTPException(status_code=400, detail=f"Unsupported broker: {bname}")
    if bname == "SIMULATED":
        raise HTTPException(status_code=400, detail="Simulated broker is built-in.")

    meta = SUPPORTED_BROKERS[bname]
    enc = vault.encrypt_json(req.credentials)
    conn = db.query(BrokerConnection).filter(BrokerConnection.user_id == current_user.id, BrokerConnection.broker_name == bname).first()
    if not conn:
        conn = BrokerConnection(
            user_id=current_user.id,
            broker_name=bname,
            display_name=meta["name"],
        )
        db.add(conn)

    conn.client_id = sanitize_text(req.client_id)
    conn.encrypted_credentials = enc
    conn.sebi_compliance_verified = req.sebi_compliance_verified
    conn.static_ip_verified = req.static_ip_verified
    # Keep live broker DISABLED until OAuth session & SEBI compliance are both verified
    conn.is_enabled = False
    conn.status = "CONFIGURED_DISABLED"
    conn.notes = "Credentials encrypted at rest. Complete official OAuth/2FA session & SEBI compliance verification before enabling."
    conn.last_verified_at = now_ist()

    db.add(AuditLog(user_id=current_user.id, action="BROKER_CREDENTIALS_SAVED", resource=bname, details_json={"sebi_verified": req.sebi_compliance_verified}))
    db.commit()
    return {"id": conn.id, "status": conn.status, "is_enabled": conn.is_enabled}


@router.post("/{conn_id}/revoke")
def revoke_broker(conn_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conn = db.query(BrokerConnection).filter(BrokerConnection.id == conn_id, BrokerConnection.user_id == current_user.id).first()
    if not conn:
        raise HTTPException(status_code=404, detail="Broker connection not found.")
    if conn.broker_name == "SIMULATED":
        raise HTTPException(status_code=400, detail="Simulated paper broker cannot be revoked.")
    conn.encrypted_credentials = ""
    conn.is_enabled = False
    conn.status = "REVOKED"
    conn.sebi_compliance_verified = False
    db.add(AuditLog(user_id=current_user.id, action="BROKER_REVOKED", resource=conn.broker_name))
    db.commit()
    return {"status": "REVOKED", "is_enabled": False}
