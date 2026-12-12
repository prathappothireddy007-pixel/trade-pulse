from datetime import datetime, timedelta
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.market_hours import now_ist
from app.core.security import SecretVault, mask_secret, sanitize_text
from app.engines.broker_adapter import (
    SUPPORTED_BROKERS,
    ZerodhaKiteAdapter,
    get_live_broker_adapter,
)
from app.models.analytics import AuditLog, BrokerConnection
from app.models.user import User

router = APIRouter(prefix="/api/brokers", tags=["Broker Integration"])
vault = SecretVault()
settings = get_settings()

DEFAULT_PERMISSIONS = {
    "market_data": False,
    "manual_orders": False,
    "auto_orders": False,
    "derivatives": False,
    "options_buying": False,
    "options_selling": False,
}


def _serialize_connection(r: BrokerConnection) -> dict[str, Any]:
    perms = dict(DEFAULT_PERMISSIONS)
    if r.permissions_json:
        perms.update(r.permissions_json)
    return {
        "id": r.id,
        "broker_name": r.broker_name,
        "display_name": r.display_name,
        "client_id_masked": mask_secret(r.client_id),
        "status": r.status,
        "is_enabled": r.is_enabled,
        "sebi_compliance_verified": r.sebi_compliance_verified,
        "static_ip_verified": r.static_ip_verified,
        "static_ip_address": r.static_ip_address,
        "algo_id": r.algo_id,
        "sandbox_mode": r.sandbox_mode,
        "token_expires_at": r.token_expires_at.isoformat() if r.token_expires_at else None,
        "permissions": perms,
        "account_funds": r.account_funds_json or {},
        "last_reconciled_at": r.last_reconciled_at.isoformat() if r.last_reconciled_at else None,
        "api_rate_limit_per_sec": r.api_rate_limit_per_sec,
        "notes": r.notes,
        "last_verified_at": r.last_verified_at.isoformat() if r.last_verified_at else None,
    }


@router.get("/supported")
def list_supported_brokers():
    return SUPPORTED_BROKERS


@router.get("/connections")
def list_connections(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(BrokerConnection).filter(BrokerConnection.user_id == current_user.id).all()
    return [_serialize_connection(r) for r in rows]


class ConnectBrokerReq(BaseModel):
    broker_name: str
    client_id: str
    credentials: dict[str, Any] = {}  # Encrypted via Fernet at rest, never returned to frontend
    sebi_compliance_verified: bool = False
    static_ip_verified: bool = False
    static_ip_address: str = ""
    algo_id: str = "99999"
    sandbox_mode: bool = False
    permissions: dict[str, bool] = {}


@router.post("/connect")
def save_broker_connection(req: ConnectBrokerReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    bname = req.broker_name.upper()
    if bname not in SUPPORTED_BROKERS:
        raise HTTPException(status_code=400, detail=f"Unsupported broker: {bname}")
    if bname == "SIMULATED":
        raise HTTPException(status_code=400, detail="Simulated broker is built-in.")

    meta = SUPPORTED_BROKERS[bname]
    creds_payload = dict(req.credentials or {})
    if req.client_id and "client_id" not in creds_payload:
        creds_payload["client_id"] = sanitize_text(req.client_id)

    enc = vault.encrypt_json(creds_payload)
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
    conn.static_ip_address = sanitize_text(req.static_ip_address)
    conn.algo_id = sanitize_text(req.algo_id) or "99999"
    conn.sandbox_mode = bool(req.sandbox_mode and meta.get("supports_sandbox", False))
    perms = dict(DEFAULT_PERMISSIONS)
    for k, v in (req.permissions or {}).items():
        if k in perms:
            perms[k] = bool(v)
    conn.permissions_json = perms

    # Keep disabled until live API session verification succeeds
    conn.is_enabled = False
    conn.status = "CONFIGURED_UNVERIFIED"
    conn.notes = "Credentials encrypted at rest. Click 'Verify & Sync Session' to authenticate against official broker API."
    conn.last_verified_at = now_ist()

    db.add(AuditLog(
        user_id=current_user.id,
        action="BROKER_CREDENTIALS_SAVED",
        resource=bname,
        details_json={"sebi_verified": req.sebi_compliance_verified, "static_ip_verified": req.static_ip_verified, "sandbox": conn.sandbox_mode},
    ))
    db.commit()
    db.refresh(conn)
    return _serialize_connection(conn)


@router.get("/{conn_id}/oauth-url")
def get_oauth_url(conn_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conn = db.query(BrokerConnection).filter(BrokerConnection.id == conn_id, BrokerConnection.user_id == current_user.id).first()
    if not conn:
        raise HTTPException(status_code=404, detail="Broker connection not found.")
    creds = vault.decrypt_json(conn.encrypted_credentials) if conn.encrypted_credentials else {}
    if conn.broker_name == "ZERODHA_KITE":
        api_key = creds.get("api_key", "")
        if not api_key:
            raise HTTPException(status_code=400, detail="Save your Kite API Key first.")
        return {"oauth_url": ZerodhaKiteAdapter.build_oauth_login_url(api_key), "flow": "REQUEST_TOKEN"}
    if conn.broker_name == "UPSTOX":
        api_key = creds.get("api_key", "")
        redir = creds.get("redirect_uri", "")
        return {
            "oauth_url": f"https://api.upstox.com/v2/login/authorization/dialog?response_type=code&client_id={api_key}&redirect_uri={redir}",
            "flow": "AUTH_CODE",
        }
    if conn.broker_name == "FYERS":
        app_id = creds.get("app_id", "")
        redir = creds.get("redirect_uri", "")
        return {
            "oauth_url": f"https://api-t1.fyers.in/api/v3/generate-authcode?client_id={app_id}&redirect_uri={redir}&response_type=code&state=tradepulse",
            "flow": "AUTH_CODE",
        }
    return {
        "oauth_url": None,
        "flow": "DIRECT_DAILY_TOKEN",
        "instructions": f"Generate a fresh daily access token from your {conn.display_name} developer portal and paste it via Session Verification.",
    }


class OAuthExchangeReq(BaseModel):
    request_token: Optional[str] = None
    access_token: Optional[str] = None


@router.post("/{conn_id}/oauth-exchange")
def oauth_exchange(conn_id: int, req: OAuthExchangeReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conn = db.query(BrokerConnection).filter(BrokerConnection.id == conn_id, BrokerConnection.user_id == current_user.id).first()
    if not conn:
        raise HTTPException(status_code=404, detail="Broker connection not found.")
    creds = vault.decrypt_json(conn.encrypted_credentials) if conn.encrypted_credentials else {}

    if conn.broker_name == "ZERODHA_KITE" and req.request_token:
        adapter = ZerodhaKiteAdapter(creds)
        res = adapter.exchange_request_token(req.request_token.strip())
        if not res.get("ok"):
            raise HTTPException(status_code=400, detail=res.get("message", "Kite token exchange failed."))
        creds["access_token"] = res["access_token"]
    elif req.access_token:
        creds["access_token"] = req.access_token.strip()
    else:
        raise HTTPException(status_code=400, detail="Provide request_token (OAuth) or daily access_token.")

    conn.encrypted_credentials = vault.encrypt_json(creds)
    conn.token_expires_at = now_ist() + timedelta(hours=18)
    db.add(AuditLog(user_id=current_user.id, action="BROKER_TOKEN_UPDATED", resource=conn.broker_name))
    db.commit()
    return verify_broker_session(conn_id, current_user=current_user, db=db)


@router.post("/{conn_id}/verify")
def verify_broker_session(conn_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conn = db.query(BrokerConnection).filter(BrokerConnection.id == conn_id, BrokerConnection.user_id == current_user.id).first()
    if not conn:
        raise HTTPException(status_code=404, detail="Broker connection not found.")
    if conn.broker_name == "SIMULATED":
        return _serialize_connection(conn)

    creds = vault.decrypt_json(conn.encrypted_credentials) if conn.encrypted_credentials else {}
    adapter = get_live_broker_adapter(conn.broker_name, creds, sandbox_mode=conn.sandbox_mode)
    res = adapter.verify_session()
    now = now_ist()
    conn.last_verified_at = now

    if res.get("connected"):
        funds = res.get("funds") or {}
        conn.account_funds_json = funds
        exp_iso = res.get("token_expires_at")
        conn.token_expires_at = datetime.fromisoformat(exp_iso) if exp_iso else (now + timedelta(hours=18))
        perms = dict(DEFAULT_PERMISSIONS)
        perms.update(conn.permissions_json or {})
        perms["market_data"] = True
        perms["manual_orders"] = True
        if conn.sebi_compliance_verified and conn.static_ip_verified:
            perms["auto_orders"] = True
        perms["derivatives"] = True
        perms["options_buying"] = True
        conn.permissions_json = perms

        if conn.sebi_compliance_verified and conn.static_ip_verified:
            conn.status = "CONNECTED"
            conn.is_enabled = True
            conn.notes = f"{res.get('message', 'Verified')} Equity/Margin synced."
        else:
            conn.status = "PENDING_COMPLIANCE"
            conn.is_enabled = False
            conn.notes = "Broker API authenticated & funds synced, but Static IPv4 whitelist and SEBI compliance must be verified before enabling execution."
    else:
        conn.status = "AUTH_FAILED"
        conn.is_enabled = False
        conn.notes = res.get("message") or "Official broker session verification failed."

    db.add(AuditLog(
        user_id=current_user.id,
        action="BROKER_SESSION_VERIFIED" if res.get("connected") else "BROKER_SESSION_FAILED",
        resource=conn.broker_name,
        details_json={"status": conn.status, "message": conn.notes},
    ))
    db.commit()
    db.refresh(conn)
    return _serialize_connection(conn)


@router.post("/{conn_id}/sync-funds")
def sync_broker_funds(conn_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conn = db.query(BrokerConnection).filter(BrokerConnection.id == conn_id, BrokerConnection.user_id == current_user.id).first()
    if not conn or conn.broker_name == "SIMULATED":
        raise HTTPException(status_code=404, detail="Live broker connection not found.")
    creds = vault.decrypt_json(conn.encrypted_credentials) if conn.encrypted_credentials else {}
    adapter = get_live_broker_adapter(conn.broker_name, creds, sandbox_mode=conn.sandbox_mode)
    try:
        funds = adapter.get_funds()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to sync funds from {conn.display_name}: {exc}")
    conn.account_funds_json = funds
    db.add(AuditLog(user_id=current_user.id, action="BROKER_FUNDS_SYNCED", resource=conn.broker_name))
    db.commit()
    return {"funds": funds}


class ComplianceUpdateReq(BaseModel):
    static_ip_address: str = ""
    static_ip_verified: bool = False
    algo_id: str = "99999"
    sebi_compliance_verified: bool = False
    permissions: dict[str, bool] = {}


@router.post("/{conn_id}/compliance")
def update_compliance(conn_id: int, req: ComplianceUpdateReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conn = db.query(BrokerConnection).filter(BrokerConnection.id == conn_id, BrokerConnection.user_id == current_user.id).first()
    if not conn or conn.broker_name == "SIMULATED":
        raise HTTPException(status_code=404, detail="Live broker connection not found.")
    conn.static_ip_address = sanitize_text(req.static_ip_address)
    conn.static_ip_verified = bool(req.static_ip_verified and conn.static_ip_address)
    conn.algo_id = sanitize_text(req.algo_id) or "99999"
    conn.sebi_compliance_verified = req.sebi_compliance_verified
    perms = dict(DEFAULT_PERMISSIONS)
    perms.update(conn.permissions_json or {})
    for k, v in (req.permissions or {}).items():
        if k in perms:
            perms[k] = bool(v)
    conn.permissions_json = perms

    # Enable only if already authenticated with valid token + SEBI/Static IP complete
    if conn.status in ("CONNECTED", "PENDING_COMPLIANCE") and conn.token_expires_at and conn.token_expires_at > now_ist():
        if conn.sebi_compliance_verified and conn.static_ip_verified:
            conn.status = "CONNECTED"
            conn.is_enabled = True
        else:
            conn.status = "PENDING_COMPLIANCE"
            conn.is_enabled = False

    db.add(AuditLog(user_id=current_user.id, action="BROKER_COMPLIANCE_UPDATED", resource=conn.broker_name, details_json={"static_ip": conn.static_ip_address, "algo_id": conn.algo_id}))
    db.commit()
    db.refresh(conn)
    return _serialize_connection(conn)


@router.post("/{conn_id}/reconcile")
def reconcile_broker(conn_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    from app.engines.order_engine import order_engine

    conn = db.query(BrokerConnection).filter(BrokerConnection.id == conn_id, BrokerConnection.user_id == current_user.id).first()
    if not conn or conn.broker_name == "SIMULATED":
        raise HTTPException(status_code=404, detail="Live broker connection not found.")
    return order_engine.reconcile_live_orders(db, current_user.id, conn)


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
    conn.static_ip_verified = False
    conn.token_expires_at = None
    conn.permissions_json = dict(DEFAULT_PERMISSIONS)
    conn.account_funds_json = {}
    db.add(AuditLog(user_id=current_user.id, action="BROKER_REVOKED", resource=conn.broker_name))
    db.commit()
    return {"status": "REVOKED", "is_enabled": False}
