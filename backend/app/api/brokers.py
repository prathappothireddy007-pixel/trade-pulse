from datetime import datetime, timedelta
import hashlib
import secrets
from typing import Any, Optional
from urllib.parse import quote
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.auth import _provision_user_workspace
from app.api.deps import bearer_scheme, get_current_user, require_admin
from app.core.config import get_settings
from app.core.database import get_db
from app.core.market_hours import now_ist
from app.core.security import SecretVault, create_access_token, decode_access_token, hash_password, mask_secret, sanitize_text
from app.engines.broker_adapter import (
    SUPPORTED_BROKERS,
    ZerodhaKiteAdapter,
    build_official_oauth_start_url,
    exchange_official_oauth_callback,
    get_live_broker_adapter,
)
from app.models.analytics import AuditLog, BrokerAppConfig, BrokerConnection, BrokerOAuthHandoff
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


def _get_optional_user(creds=Depends(bearer_scheme), db: Session = Depends(get_db)) -> Optional[User]:
    if not creds or not creds.credentials:
        return None
    payload = decode_access_token(creds.credentials)
    if not payload or not payload.get("sub"):
        return None
    user = db.query(User).filter(User.id == int(payload["sub"]), User.is_active == True).first()
    if not user:
        return None
    if payload.get("tv") is not None and int(payload["tv"]) != user.token_version:
        return None
    return user


def _backend_base_url(request: Request) -> str:
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "https"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}".rstrip("/")


def _safe_frontend_origin(request: Request, candidate: Optional[str] = None) -> str:
    origin = (candidate or request.headers.get("origin") or "").strip().rstrip("/")
    allowed = set(settings.cors_origin_list)
    base = _backend_base_url(request)
    if origin and (origin in allowed or origin == base):
        return origin
    return base


@router.get("/supported")
def list_supported_brokers():
    return SUPPORTED_BROKERS


@router.get("/catalog")
def public_broker_catalog(db: Session = Depends(get_db)):
    """Non-technical broker catalog for traders — never exposes API keys, secrets, or redirect URIs."""
    configs = {c.broker_name: c for c in db.query(BrokerAppConfig).all()}
    items = []
    for bname, meta in SUPPORTED_BROKERS.items():
        if bname == "SIMULATED":
            continue
        cfg = configs.get(bname)
        is_ready = bool(cfg and cfg.is_enabled_for_traders and cfg.credentials_validated)
        if is_ready:
            summary = "Ready — Sign in cleanly through official broker authentication."
        elif cfg and cfg.credentials_validated:
            summary = "Configured by administrator — awaiting activation."
        else:
            summary = "Not set up yet — ask your administrator to complete the 1-time broker setup."
        items.append({
            "broker_name": bname,
            "display_name": meta["name"],
            "trader_auth_label": meta.get("trader_auth_label") or meta["auth_method"],
            "trader_auth_description": meta.get("trader_auth_description") or "",
            "oauth_supported": bool(meta.get("oauth_supported", False)),
            "supports_sandbox": bool(meta.get("supports_sandbox", False)),
            "is_ready_for_traders": is_ready,
            "readiness_status": cfg.readiness_status if cfg else "NOT_CONFIGURED",
            "status_summary": summary,
            "docs_url": meta.get("docs_url", ""),
        })
    return {"brokers": items}


class OAuthStartReq(BaseModel):
    broker_name: str
    flow_intent: str = "connect"  # login | connect
    return_origin: Optional[str] = None


@router.post("/oauth/start")
def start_official_broker_oauth(
    req: OAuthStartReq,
    request: Request,
    response: Response,
    current_user: Optional[User] = Depends(_get_optional_user),
    db: Session = Depends(get_db),
):
    bname = req.broker_name.upper().strip()
    if bname not in SUPPORTED_BROKERS or bname == "SIMULATED":
        raise HTTPException(status_code=400, detail=f"Unsupported broker: {bname}")

    app_cfg = db.query(BrokerAppConfig).filter(BrokerAppConfig.broker_name == bname).first()
    is_admin = bool(current_user and (current_user.role or "").upper() == "ADMIN")
    if not app_cfg or not app_cfg.credentials_validated:
        raise HTTPException(
            status_code=400,
            detail=f"{SUPPORTED_BROKERS[bname]['name']} is not configured yet. Ask your administrator to complete the one-time broker setup.",
        )
    if not app_cfg.is_enabled_for_traders and not is_admin:
        raise HTTPException(
            status_code=400,
            detail=f"{SUPPORTED_BROKERS[bname]['name']} is currently disabled by your administrator.",
        )

    app_creds = vault.decrypt_json(app_cfg.encrypted_app_credentials)
    callback_url = app_cfg.redirect_uri or f"{_backend_base_url(request)}/api/brokers/callback/{bname}"
    frontend_origin = _safe_frontend_origin(request, req.return_origin)
    intent = "login" if (not current_user or req.flow_intent == "login") else "connect"
    state_token = create_access_token(
        subject=str(current_user.id) if current_user else "0",
        extra={
            "purpose": "broker_oauth_state",
            "broker_name": bname,
            "flow_intent": intent,
            "frontend_origin": frontend_origin,
            "nonce": secrets.token_hex(8),
        },
        expires_minutes=15,
    )
    res = build_official_oauth_start_url(bname, app_creds, callback_url, state=state_token)
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail=res.get("message") or "Unable to initiate official broker sign-in.")

    response.set_cookie(
        key="tp_oauth_state",
        value=state_token,
        max_age=900,
        httponly=True,
        samesite="lax",
        path="/",
    )
    return {
        "oauth_url": res["oauth_url"],
        "flow": res.get("flow", "OAUTH"),
        "broker_name": bname,
        "display_name": SUPPORTED_BROKERS[bname]["name"],
    }


def complete_official_oauth_callback(
    broker_name: str,
    params: dict[str, str],
    cookie_state: Optional[str],
    default_frontend_origin: str,
    default_callback_url: str,
    db: Session,
    http_client=None,
) -> dict[str, Any]:
    bname = broker_name.upper().strip()
    if bname not in SUPPORTED_BROKERS or bname == "SIMULATED":
        return {"ok": False, "redirect_url": f"{default_frontend_origin}/?broker_error={quote('Unsupported broker callback.')}"}

    err_param = params.get("error_description") or params.get("error") or params.get("message")
    if (params.get("status") or "").lower() == "error" or params.get("error"):
        msg = sanitize_text(err_param or f"{SUPPORTED_BROKERS[bname]['name']} login was cancelled or denied.")
        return {"ok": False, "redirect_url": f"{default_frontend_origin}/?broker_error={quote(msg)}"}

    raw_state = (params.get("state") or cookie_state or "").strip()
    state_payload = decode_access_token(raw_state) if raw_state else None
    if not state_payload or state_payload.get("purpose") != "broker_oauth_state" or state_payload.get("broker_name") != bname:
        msg = "Security verification expired or invalid during broker login. Please try connecting again."
        return {"ok": False, "redirect_url": f"{default_frontend_origin}/?broker_error={quote(msg)}"}

    frontend_origin = state_payload.get("frontend_origin") or default_frontend_origin
    app_cfg = db.query(BrokerAppConfig).filter(BrokerAppConfig.broker_name == bname).first()
    if not app_cfg or not app_cfg.encrypted_app_credentials:
        return {"ok": False, "redirect_url": f"{frontend_origin}/?broker_error={quote('Broker application setup missing.')}"}

    app_creds = vault.decrypt_json(app_cfg.encrypted_app_credentials)
    callback_url = app_cfg.redirect_uri or default_callback_url
    exchanged = exchange_official_oauth_callback(bname, app_creds, callback_url, params, http_client=http_client)
    if not exchanged.get("ok"):
        msg = exchanged.get("message") or "Could not verify broker authorization."
        return {"ok": False, "redirect_url": f"{frontend_origin}/?broker_error={quote(msg)}"}

    access_token = exchanged["access_token"]
    client_id = (exchanged.get("client_id") or app_creds.get("client_id") or "").strip()
    user_creds = {
        **app_creds,
        "client_id": client_id,
        "access_token": access_token,
    }
    adapter = get_live_broker_adapter(bname, user_creds, sandbox_mode=app_cfg.sandbox_mode, http_client=http_client)
    ver = adapter.verify_session()
    if not ver.get("connected"):
        msg = ver.get("message") or "Broker session verification failed."
        return {"ok": False, "redirect_url": f"{frontend_origin}/?broker_error={quote(msg)}"}

    target_user: Optional[User] = None
    sub_uid = int(state_payload.get("sub") or 0)
    if sub_uid > 0:
        target_user = db.query(User).filter(User.id == sub_uid, User.is_active == True).first()

    if not target_user:
        # Locate existing trader linked to this broker + client_id or provision a seamless trader account
        if client_id:
            existing_conn = (
                db.query(BrokerConnection)
                .filter(BrokerConnection.broker_name == bname, BrokerConnection.client_id == client_id)
                .order_by(BrokerConnection.id.asc())
                .first()
            )
            if existing_conn:
                target_user = db.query(User).filter(User.id == existing_conn.user_id, User.is_active == True).first()

    if not target_user:
        safe_cid = "".join(ch for ch in (client_id or secrets.token_hex(3)) if ch.isalnum()).lower() or secrets.token_hex(3)
        uname = f"{bname.lower()}_{safe_cid}"[:60]
        if db.query(User).filter(User.username == uname).first():
            uname = f"{uname[:50]}_{secrets.token_hex(3)}"
        email = (exchanged.get("email") or "").strip().lower()
        if not email or db.query(User).filter(User.email == email).first():
            email = f"{uname}@broker.tradepulse.local"
        display = sanitize_text(exchanged.get("trader_name") or f"{SUPPORTED_BROKERS[bname]['name']} Trader")
        target_user = User(
            username=uname,
            email=email,
            full_name=display,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            role="TRADER",
            is_active=True,
            is_demo=False,
            onboarding_completed=True,
        )
        db.add(target_user)
        db.flush()
        _provision_user_workspace(db, target_user, is_demo=False)

    conn = (
        db.query(BrokerConnection)
        .filter(BrokerConnection.user_id == target_user.id, BrokerConnection.broker_name == bname)
        .first()
    )
    if not conn:
        conn = BrokerConnection(
            user_id=target_user.id,
            broker_name=bname,
            display_name=SUPPORTED_BROKERS[bname]["name"],
        )
        db.add(conn)

    now = now_ist()
    conn.client_id = client_id or conn.client_id or "VERIFIED"
    conn.encrypted_credentials = vault.encrypt_json(user_creds)
    conn.sandbox_mode = app_cfg.sandbox_mode
    conn.sebi_compliance_verified = app_cfg.sebi_compliance_verified
    conn.static_ip_verified = app_cfg.static_ip_verified
    conn.static_ip_address = app_cfg.static_ip_address
    conn.algo_id = app_cfg.algo_id or "99999"
    conn.account_funds_json = ver.get("funds") or {}
    exp_iso = ver.get("token_expires_at")
    conn.token_expires_at = datetime.fromisoformat(exp_iso) if exp_iso else (now + timedelta(hours=18))
    conn.last_verified_at = now
    conn.permissions_json = {
        "market_data": True,
        "manual_orders": True,
        "auto_orders": bool(conn.sebi_compliance_verified and conn.static_ip_verified),
        "derivatives": True,
        "options_buying": True,
        "options_selling": False,
    }
    if conn.sebi_compliance_verified and conn.static_ip_verified:
        conn.status = "CONNECTED"
        conn.is_enabled = True
        conn.notes = f"Connected via official {SUPPORTED_BROKERS[bname]['name']} login. Equity & margins synced."
    else:
        conn.status = "PENDING_COMPLIANCE"
        conn.is_enabled = False
        conn.notes = "Official broker login verified & funds synced. Live orders await administrator SEBI/Static IP compliance activation."

    db.add(AuditLog(
        user_id=target_user.id,
        action="BROKER_OAUTH_CONNECTED",
        resource=bname,
        details_json={"status": conn.status, "flow_intent": state_payload.get("flow_intent")},
    ))

    if sub_uid <= 0 or state_payload.get("flow_intent") == "login":
        raw_code = secrets.token_urlsafe(32)
        db.add(BrokerOAuthHandoff(
            code_hash=hashlib.sha256(raw_code.encode("utf-8")).hexdigest(),
            user_id=target_user.id,
            broker_name=bname,
            expires_at=now + timedelta(minutes=5),
            used=False,
        ))
        db.commit()
        return {
            "ok": True,
            "user_id": target_user.id,
            "redirect_url": f"{frontend_origin}/?broker_handoff={quote(raw_code)}&broker={quote(bname)}",
        }

    db.commit()
    return {
        "ok": True,
        "user_id": target_user.id,
        "redirect_url": f"{frontend_origin}/?broker_connected={quote(bname)}",
    }


@router.get("/callback/{broker_name}")
def official_broker_oauth_callback(broker_name: str, request: Request, db: Session = Depends(get_db)):
    params = {k: str(v) for k, v in request.query_params.items()}
    cookie_state = request.cookies.get("tp_oauth_state")
    base = _backend_base_url(request)
    res = complete_official_oauth_callback(
        broker_name=broker_name,
        params=params,
        cookie_state=cookie_state,
        default_frontend_origin=base,
        default_callback_url=f"{base}/api/brokers/callback/{broker_name.upper()}",
        db=db,
    )
    resp = RedirectResponse(url=res["redirect_url"], status_code=302)
    resp.delete_cookie("tp_oauth_state", path="/")
    return resp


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
def save_broker_connection(req: ConnectBrokerReq, current_user: User = Depends(require_admin), db: Session = Depends(get_db)):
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
def update_compliance(conn_id: int, req: ComplianceUpdateReq, current_user: User = Depends(require_admin), db: Session = Depends(get_db)):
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
