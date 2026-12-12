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
from app.core.market_hours import now_ist, to_ist
from app.core.security import SecretVault, create_access_token, decode_access_token, hash_password, mask_secret, sanitize_text
from app.engines.broker_adapter import (
    BrokerAdapter,
    SUPPORTED_BROKERS,
    ZerodhaKiteAdapter,
    build_official_oauth_start_url,
    exchange_official_oauth_callback,
    generate_pkce_pair,
    get_live_broker_adapter,
)
from app.models.analytics import AuditLog, BrokerAppConfig, BrokerConnection, BrokerOAuthHandoff
from app.models.trading import Holding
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


def _is_connection_expired(r: BrokerConnection) -> bool:
    return bool(r.token_expires_at and to_ist(r.token_expires_at) <= now_ist())


def _serialize_connection(r: BrokerConnection) -> dict[str, Any]:
    perms = dict(DEFAULT_PERMISSIONS)
    if r.permissions_json:
        perms.update(r.permissions_json)
    expired = _is_connection_expired(r) if r.broker_name != "SIMULATED" else False
    effective_status = "RECONNECT_REQUIRED" if (r.broker_name != "SIMULATED" and (expired or r.status == "AUTH_FAILED")) else r.status
    return {
        "id": r.id,
        "broker_name": r.broker_name,
        "display_name": SUPPORTED_BROKERS.get(r.broker_name, {}).get("name") or r.display_name,
        "technical_name": SUPPORTED_BROKERS.get(r.broker_name, {}).get("technical_name", ""),
        "connection_mode": r.connection_mode or "INDIVIDUAL",
        "account_name": r.account_name or "",
        "client_id_masked": mask_secret(r.client_id),
        "status": effective_status,
        "reconnect_required": bool(expired or r.status in ("AUTH_FAILED", "CONFIGURED_UNVERIFIED", "REVOKED")),
        "is_enabled": bool(r.is_enabled and not expired),
        "sebi_compliance_verified": r.sebi_compliance_verified,
        "static_ip_verified": r.static_ip_verified,
        "static_ip_address": r.static_ip_address,
        "algo_id": r.algo_id,
        "sandbox_mode": r.sandbox_mode,
        "token_expires_at": r.token_expires_at.isoformat() if r.token_expires_at else None,
        "permissions": perms,
        "authorized_segments": r.authorized_segments_json or [],
        "account_funds": r.account_funds_json or {},
        "synced_snapshot": r.synced_snapshot_json or {},
        "last_reconciled_at": r.last_reconciled_at.isoformat() if r.last_reconciled_at else None,
        "api_rate_limit_per_sec": r.api_rate_limit_per_sec,
        "notes": r.notes,
        "last_verified_at": r.last_verified_at.isoformat() if r.last_verified_at else None,
    }


def sync_broker_account_snapshot(db: Session, conn: BrokerConnection, adapter: BrokerAdapter) -> dict[str, Any]:
    """Synchronizes confirmed profile, funds, holdings, orders, positions, and trades from the broker."""
    now = now_ist()
    try:
        profile = adapter.get_profile() or {}
    except Exception:
        profile = {}
    if profile.get("account_name"):
        conn.account_name = sanitize_text(str(profile["account_name"]))
    if profile.get("client_id") and not conn.client_id:
        conn.client_id = sanitize_text(str(profile["client_id"]))
    if profile.get("segments"):
        conn.authorized_segments_json = [str(s) for s in profile["segments"]]
    elif not conn.authorized_segments_json:
        conn.authorized_segments_json = ["NSE", "BSE", "NFO"]

    try:
        funds = adapter.get_funds()
        if funds:
            conn.account_funds_json = funds
    except Exception:
        pass

    try:
        holdings = adapter.get_holdings() or []
    except Exception:
        holdings = []

    try:
        orders = adapter.get_orders() or []
    except Exception:
        orders = []

    try:
        positions = adapter.get_positions() or []
    except Exception:
        positions = []

    try:
        trades = adapter.get_trades() or []
    except Exception:
        trades = []

    # Replace confirmed LIVE holdings cleanly without touching PAPER holdings
    db.query(Holding).filter(
        Holding.user_id == conn.user_id,
        Holding.execution_mode == "LIVE",
        Holding.is_simulated == False,
    ).delete()
    for h in holdings:
        sym = sanitize_text(str(h.get("trading_symbol") or ""))
        qty = int(h.get("quantity") or 0)
        if not sym or qty <= 0:
            continue
        avg_p = float(h.get("average_price") or 0)
        last_p = float(h.get("last_price") or avg_p or 0)
        db.add(Holding(
            user_id=conn.user_id,
            execution_mode="LIVE",
            trading_symbol=sym,
            exchange=sanitize_text(str(h.get("exchange") or "NSE"))[:16],
            quantity=qty,
            average_price=avg_p,
            last_price=last_p,
            is_simulated=False,
        ))

    pending_statuses = {"PENDING", "OPEN", "TRIGGER PENDING", "TRANSIT", "VALIDATION PENDING"}
    pending_count = sum(
        1 for o in orders
        if str(o.get("status") or o.get("orderStatus") or o.get("order_status") or "").upper() in pending_statuses
    )

    snapshot = {
        "synced_at": now.isoformat(),
        "account_name": conn.account_name,
        "segments": conn.authorized_segments_json or [],
        "holdings_count": len(holdings),
        "holdings": holdings[:25],
        "open_positions_count": len(positions),
        "pending_orders_count": pending_count,
        "orders_count": len(orders),
        "trades_count": len(trades),
    }
    conn.synced_snapshot_json = snapshot
    conn.last_reconciled_at = now
    return snapshot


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


STATUS_DISPLAY_LABELS = {
    "CONNECTED": "Connected",
    "RECONNECT_REQUIRED": "Reconnect Required",
    "READY_TO_CONNECT": "Ready to Connect",
    "INDIVIDUAL_SETUP_REQUIRED": "Individual Setup Required",
    "AWAITING_BROKER_APPROVAL": "Awaiting Broker Approval",
    "CURRENTLY_UNAVAILABLE": "Currently Unavailable",
}


@router.get("/catalog")
def public_broker_catalog(
    request: Request,
    current_user: Optional[User] = Depends(_get_optional_user),
    db: Session = Depends(get_db),
):
    """Multi-user broker catalog showing honest connection methods & status without exposing secrets."""
    configs = {c.broker_name: c for c in db.query(BrokerAppConfig).all()}
    user_conns: dict[str, BrokerConnection] = {}
    if current_user:
        for uc in db.query(BrokerConnection).filter(BrokerConnection.user_id == current_user.id).all():
            user_conns[uc.broker_name] = uc

    base = _backend_base_url(request)
    items = []
    for bname, meta in SUPPORTED_BROKERS.items():
        if bname == "SIMULATED":
            continue
        cfg = configs.get(bname)
        uc = user_conns.get(bname)
        platform_ready = bool(cfg and cfg.is_enabled_for_traders and cfg.credentials_validated)
        uc_expired = _is_connection_expired(uc) if uc else False

        user_conn_id = uc.id if uc else None
        user_has_oauth_app = False
        if uc and uc.encrypted_credentials:
            try:
                ucreds = vault.decrypt_json(uc.encrypted_credentials)
                user_has_oauth_app = bool(ucreds.get("api_key") or ucreds.get("app_id"))
            except Exception:
                user_has_oauth_app = False

        if uc and uc.status in ("CONNECTED", "PENDING_COMPLIANCE") and not uc_expired:
            status_code = "CONNECTED"
            summary = f"Connected ({'Platform Login' if uc.connection_mode == 'PLATFORM_OAUTH' else 'Individual Account'}). Account synced."
        elif uc and (uc_expired or uc.status == "AUTH_FAILED" or (uc.status == "CONFIGURED_UNVERIFIED" and user_has_oauth_app and meta.get("oauth_supported"))):
            status_code = "RECONNECT_REQUIRED"
            summary = "Daily broker session expired or awaiting sign-in. Click Reconnect Account to sign in officially."
        elif platform_ready:
            status_code = "READY_TO_CONNECT"
            summary = "Ready — Sign in directly on your broker's official page with OTP/2FA."
        elif meta.get("multi_user_mode") == "PARTNER_APPROVAL_REQUIRED" and not meta.get("individual_setup_supported"):
            status_code = "AWAITING_BROKER_APPROVAL"
            summary = meta.get("partner_approval_notes") or "Awaiting broker multi-user partner approval."
        elif meta.get("individual_setup_supported"):
            status_code = "INDIVIDUAL_SETUP_REQUIRED"
            if meta.get("multi_user_mode") == "INDIVIDUAL_ONLY":
                summary = "Multi-user login is not offered by this broker. Connect privately using your own Groww Trade API token."
            elif meta.get("multi_user_mode") == "DEVELOPER_PORTAL_NO_DEMAT":
                summary = "Multi-user platform key not published yet — connect using your own Angel One SmartAPI key or wait for platform setup."
            else:
                summary = "Multi-user platform login awaits broker partner approval. Meanwhile, you can connect your own brokerage API privately."
        else:
            status_code = "CURRENTLY_UNAVAILABLE"
            summary = "This broker integration is currently unavailable."

        connection_methods = []
        if meta.get("multi_user_supported"):
            connection_methods.append({
                "mode": "PLATFORM_OAUTH",
                "label": "Official Platform Login (Multi-User)",
                "available_now": platform_ready,
                "reason": "Ready for one-click broker redirect." if platform_ready else (meta.get("partner_approval_notes") or "Awaiting platform partner configuration."),
            })
        if meta.get("individual_setup_supported"):
            connection_methods.append({
                "mode": "INDIVIDUAL",
                "label": "Connect My Own Broker Account (Isolated)",
                "available_now": True,
                "reason": "Your own broker API keys/tokens stay strictly encrypted to your user account and are never shared.",
            })

        items.append({
            "broker_name": bname,
            "display_name": meta["name"],
            "technical_name": meta.get("technical_name", meta["name"]),
            "status": status_code,
            "status_label": STATUS_DISPLAY_LABELS.get(status_code, status_code),
            "status_summary": summary,
            "trader_auth_label": meta.get("trader_auth_label") or meta["auth_method"],
            "trader_auth_description": meta.get("trader_auth_description") or "",
            "oauth_supported": bool(meta.get("oauth_supported", False)),
            "supports_sandbox": bool(meta.get("supports_sandbox", False)),
            "multi_user_supported": bool(meta.get("multi_user_supported", False)),
            "multi_user_mode": meta.get("multi_user_mode", "INDIVIDUAL_ONLY"),
            "developer_demat_required": bool(meta.get("developer_demat_required", True)),
            "individual_setup_supported": bool(meta.get("individual_setup_supported", False)),
            "can_platform_oauth": platform_ready,
            "is_ready_for_traders": platform_ready,
            "user_connection_id": user_conn_id,
            "user_has_individual_app": user_has_oauth_app,
            "capabilities": meta.get("capabilities", []),
            "connection_methods": connection_methods,
            "individual_fields": meta.get("individual_fields", []),
            "individual_setup_steps": meta.get("individual_setup_steps", []),
            "callback_url": f"{base}/api/brokers/callback/{bname}",
            "developer_portal_url": meta.get("developer_portal_url", ""),
            "docs_url": meta.get("docs_url", ""),
            "partner_approval_notes": meta.get("partner_approval_notes", ""),
            "api_cost_summary": meta.get("api_cost_summary", ""),
            "sebi_notes": meta.get("sebi_notes", ""),
        })
    return {"brokers": items}


class OAuthStartReq(BaseModel):
    broker_name: str
    flow_intent: str = "connect"  # login | connect
    return_origin: Optional[str] = None
    connection_id: Optional[int] = None


def _issue_oauth_redirect(
    bname: str,
    app_creds: dict[str, Any],
    callback_url: str,
    frontend_origin: str,
    intent: str,
    user_id: Optional[int],
    conn_id: Optional[int],
    response: Response,
) -> dict[str, Any]:
    verifier, challenge = generate_pkce_pair()
    nonce = secrets.token_hex(12)
    state_token = create_access_token(
        subject=str(user_id) if user_id else "0",
        extra={
            "purpose": "broker_oauth_state",
            "broker_name": bname,
            "flow_intent": intent,
            "frontend_origin": frontend_origin,
            "conn_id": conn_id,
            "pkce_verifier": verifier,
            "nonce": nonce,
        },
        expires_minutes=15,
    )
    res = build_official_oauth_start_url(bname, app_creds, callback_url, state=state_token, code_challenge=challenge)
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

    # Allow individual user OAuth start when user passes their own connection_id or has saved an individual app
    if req.connection_id:
        if not current_user:
            raise HTTPException(status_code=401, detail="Sign in required to use an individual broker connection.")
        conn = db.query(BrokerConnection).filter(
            BrokerConnection.id == req.connection_id,
            BrokerConnection.user_id == current_user.id,
        ).first()
        if not conn or conn.broker_name != bname:
            raise HTTPException(status_code=404, detail="Individual broker connection not found.")
        ucreds = vault.decrypt_json(conn.encrypted_credentials) if conn.encrypted_credentials else {}
        callback_url = ucreds.get("redirect_uri") or f"{_backend_base_url(request)}/api/brokers/callback/{bname}"
        frontend_origin = _safe_frontend_origin(request, req.return_origin)
        return _issue_oauth_redirect(bname, ucreds, callback_url, frontend_origin, "connect", current_user.id, conn.id, response)

    app_cfg = db.query(BrokerAppConfig).filter(BrokerAppConfig.broker_name == bname).first()
    is_admin = bool(current_user and (current_user.role or "").upper() == "ADMIN")
    if app_cfg and app_cfg.credentials_validated and (app_cfg.is_enabled_for_traders or is_admin):
        app_creds = vault.decrypt_json(app_cfg.encrypted_app_credentials)
        callback_url = app_cfg.redirect_uri or f"{_backend_base_url(request)}/api/brokers/callback/{bname}"
        frontend_origin = _safe_frontend_origin(request, req.return_origin)
        intent = "login" if (not current_user or req.flow_intent == "login") else "connect"
        return _issue_oauth_redirect(bname, app_creds, callback_url, frontend_origin, intent, current_user.id if current_user else None, None, response)

    # Fallback: if signed-in user already saved their own INDIVIDUAL OAuth app for this broker
    if current_user:
        uc = db.query(BrokerConnection).filter(BrokerConnection.user_id == current_user.id, BrokerConnection.broker_name == bname).first()
        if uc and uc.encrypted_credentials:
            ucreds = vault.decrypt_json(uc.encrypted_credentials)
            if ucreds.get("api_key") or ucreds.get("app_id"):
                callback_url = ucreds.get("redirect_uri") or f"{_backend_base_url(request)}/api/brokers/callback/{bname}"
                frontend_origin = _safe_frontend_origin(request, req.return_origin)
                return _issue_oauth_redirect(bname, ucreds, callback_url, frontend_origin, "connect", current_user.id, uc.id, response)

    meta = SUPPORTED_BROKERS[bname]
    raise HTTPException(
        status_code=400,
        detail=meta.get("partner_approval_notes") or f"{meta['name']} requires platform partner setup or individual account configuration.",
    )


@router.post("/connections/{conn_id}/oauth/start")
def start_individual_connection_oauth(
    conn_id: int,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Initiates official OAuth using either the user's own isolated connection or platform OAuth."""
    conn = db.query(BrokerConnection).filter(BrokerConnection.id == conn_id, BrokerConnection.user_id == current_user.id).first()
    if not conn or conn.broker_name == "SIMULATED":
        raise HTTPException(status_code=404, detail="Broker connection not found.")
    frontend_origin = _safe_frontend_origin(request)
    if conn.connection_mode == "PLATFORM_OAUTH":
        app_cfg = db.query(BrokerAppConfig).filter(BrokerAppConfig.broker_name == conn.broker_name).first()
        if app_cfg and app_cfg.credentials_validated and app_cfg.is_enabled_for_traders:
            app_creds = vault.decrypt_json(app_cfg.encrypted_app_credentials)
            callback_url = app_cfg.redirect_uri or f"{_backend_base_url(request)}/api/brokers/callback/{conn.broker_name}"
            return _issue_oauth_redirect(conn.broker_name, app_creds, callback_url, frontend_origin, "connect", current_user.id, None, response)
    ucreds = vault.decrypt_json(conn.encrypted_credentials) if conn.encrypted_credentials else {}
    if not (ucreds.get("api_key") or ucreds.get("app_id")):
        raise HTTPException(status_code=400, detail="Complete your individual API Key configuration or use daily token entry for this broker.")
    callback_url = ucreds.get("redirect_uri") or f"{_backend_base_url(request)}/api/brokers/callback/{conn.broker_name}"
    return _issue_oauth_redirect(conn.broker_name, ucreds, callback_url, frontend_origin, "connect", current_user.id, conn.id, response)


class IndividualConnectReq(BaseModel):
    broker_name: str
    client_id: str = ""
    api_key: str = ""
    api_secret: str = ""
    access_token: str = ""
    sandbox_mode: bool = False
    static_ip_address: str = ""
    static_ip_verified: bool = False
    sebi_compliance_verified: bool = False
    algo_id: str = "99999"


@router.post("/individual/connect")
def connect_individual_broker_account(
    req: IndividualConnectReq,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Connects a single trader's own personal broker account privately (strictly isolated to current_user.id)."""
    bname = req.broker_name.upper().strip()
    if bname not in SUPPORTED_BROKERS or bname == "SIMULATED":
        raise HTTPException(status_code=400, detail=f"Unsupported broker: {bname}")
    meta = SUPPORTED_BROKERS[bname]
    if not meta.get("individual_setup_supported"):
        raise HTTPException(status_code=400, detail=f"{meta['name']} does not support individual setup.")

    base = _backend_base_url(request)
    callback_url = f"{base}/api/brokers/callback/{bname}"
    clean_cid = sanitize_text(req.client_id)
    clean_key = req.api_key.strip()
    clean_secret = req.api_secret.strip()
    clean_token = req.access_token.strip()

    if meta.get("oauth_supported") and not clean_token:
        # Individual OAuth setup (Zerodha Personal, Upstox, Fyers, Angel One)
        if not clean_key:
            raise HTTPException(status_code=400, detail=f"Enter your own {meta['name']} API Key / App ID.")
        if "api_secret" in meta.get("individual_fields", []) and not clean_secret:
            raise HTTPException(status_code=400, detail=f"Enter your own {meta['name']} API Secret.")
    elif not clean_token:
        raise HTTPException(status_code=400, detail=f"Enter your personal {meta['name']} daily Access Token.")
    if bname == "DHAN" and not clean_cid:
        raise HTTPException(status_code=400, detail="Enter your Dhan Client ID.")

    conn = db.query(BrokerConnection).filter(
        BrokerConnection.user_id == current_user.id,
        BrokerConnection.broker_name == bname,
    ).first()
    if not conn:
        conn = BrokerConnection(
            user_id=current_user.id,
            broker_name=bname,
            display_name=meta["name"],
        )
        db.add(conn)

    creds_payload = {
        "client_id": clean_cid,
        "api_key": clean_key,
        "app_id": clean_key,
        "api_secret": clean_secret,
        "secret_key": clean_secret,
        "access_token": clean_token,
        "redirect_uri": callback_url,
    }
    conn.connection_mode = "INDIVIDUAL"
    conn.client_id = clean_cid or conn.client_id
    conn.encrypted_credentials = vault.encrypt_json(creds_payload)
    conn.sandbox_mode = bool(req.sandbox_mode and meta.get("supports_sandbox", False))
    conn.static_ip_address = sanitize_text(req.static_ip_address)
    conn.static_ip_verified = bool(req.static_ip_verified and conn.static_ip_address)
    conn.sebi_compliance_verified = bool(req.sebi_compliance_verified)
    conn.algo_id = sanitize_text(req.algo_id) or "99999"

    if clean_token:
        db.commit()
        db.refresh(conn)
        serialized = verify_broker_session(conn.id, current_user=current_user, db=db)
        return {"next_step": "VERIFIED", "connection": serialized}

    conn.status = "CONFIGURED_UNVERIFIED"
    conn.is_enabled = False
    conn.notes = f"Private individual {meta['name']} API key saved for your account. Complete official sign-in to activate."
    db.add(AuditLog(user_id=current_user.id, action="INDIVIDUAL_BROKER_APP_SAVED", resource=bname))
    db.commit()
    db.refresh(conn)
    return {"next_step": "OFFICIAL_OAUTH_REDIRECT", "connection": _serialize_connection(conn)}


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

    # CSRF binding check when cookie & state both present
    if params.get("state") and cookie_state:
        cookie_payload = decode_access_token(cookie_state)
        if not cookie_payload or cookie_payload.get("nonce") != state_payload.get("nonce"):
            msg = "CSRF verification mismatch during broker callback. Please initiate login again."
            return {"ok": False, "redirect_url": f"{default_frontend_origin}/?broker_error={quote(msg)}"}

    frontend_origin = state_payload.get("frontend_origin") or default_frontend_origin
    sub_uid = int(state_payload.get("sub") or 0)
    conn_id = state_payload.get("conn_id")
    code_verifier = str(state_payload.get("pkce_verifier") or "")

    source_mode = "PLATFORM_OAUTH"
    app_creds: dict[str, Any] = {}
    callback_url = default_callback_url
    inherit_sandbox = False
    inherit_sebi = False
    inherit_ip = False
    inherit_ip_addr = ""
    inherit_algo = "99999"

    if conn_id:
        ind_conn = db.query(BrokerConnection).filter(
            BrokerConnection.id == int(conn_id),
            BrokerConnection.user_id == sub_uid,
            BrokerConnection.broker_name == bname,
        ).first()
        if not ind_conn or not ind_conn.encrypted_credentials:
            return {"ok": False, "redirect_url": f"{frontend_origin}/?broker_error={quote('Individual broker connection not found or unauthorized.')}"}
        source_mode = "INDIVIDUAL"
        app_creds = vault.decrypt_json(ind_conn.encrypted_credentials)
        callback_url = app_creds.get("redirect_uri") or default_callback_url
        inherit_sandbox = ind_conn.sandbox_mode
        inherit_sebi = ind_conn.sebi_compliance_verified
        inherit_ip = ind_conn.static_ip_verified
        inherit_ip_addr = ind_conn.static_ip_address
        inherit_algo = ind_conn.algo_id
    else:
        app_cfg = db.query(BrokerAppConfig).filter(BrokerAppConfig.broker_name == bname).first()
        if not app_cfg or not app_cfg.encrypted_app_credentials:
            return {"ok": False, "redirect_url": f"{frontend_origin}/?broker_error={quote('Broker platform configuration missing.')}"}
        app_creds = vault.decrypt_json(app_cfg.encrypted_app_credentials)
        callback_url = app_cfg.redirect_uri or default_callback_url
        inherit_sandbox = app_cfg.sandbox_mode
        inherit_sebi = app_cfg.sebi_compliance_verified
        inherit_ip = app_cfg.static_ip_verified
        inherit_ip_addr = app_cfg.static_ip_address
        inherit_algo = app_cfg.algo_id

    exchanged = exchange_official_oauth_callback(
        bname,
        app_creds,
        callback_url,
        params,
        code_verifier=code_verifier,
        http_client=http_client,
    )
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
    adapter = get_live_broker_adapter(bname, user_creds, sandbox_mode=inherit_sandbox, http_client=http_client)
    ver = adapter.verify_session()
    if not ver.get("connected"):
        msg = ver.get("message") or "Broker session verification failed."
        return {"ok": False, "redirect_url": f"{frontend_origin}/?broker_error={quote(msg)}"}

    target_user: Optional[User] = None
    if sub_uid > 0:
        target_user = db.query(User).filter(User.id == sub_uid, User.is_active == True).first()

    if not target_user and client_id:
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
    conn.connection_mode = source_mode
    conn.client_id = client_id or conn.client_id or "VERIFIED"
    conn.encrypted_credentials = vault.encrypt_json(user_creds)
    conn.sandbox_mode = inherit_sandbox
    conn.sebi_compliance_verified = inherit_sebi
    conn.static_ip_verified = inherit_ip
    conn.static_ip_address = inherit_ip_addr
    conn.algo_id = inherit_algo or "99999"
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
        conn.notes = f"Connected via official {SUPPORTED_BROKERS[bname]['name']} login. Account synced."
    else:
        conn.status = "PENDING_COMPLIANCE"
        conn.is_enabled = False
        conn.notes = "Official broker login verified & account synced. Live order execution awaits SEBI & Static IP confirmation."

    db.flush()
    sync_broker_account_snapshot(db, conn, adapter)

    db.add(AuditLog(
        user_id=target_user.id,
        action="BROKER_OAUTH_CONNECTED",
        resource=bname,
        details_json={"status": conn.status, "connection_mode": source_mode, "flow_intent": state_payload.get("flow_intent")},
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
            conn.notes = f"{res.get('message', 'Verified')} Account synced."
        else:
            conn.status = "PENDING_COMPLIANCE"
            conn.is_enabled = False
            conn.notes = "Broker session verified & account synced, but Static IPv4 whitelist and SEBI compliance must be confirmed before live orders."

        db.flush()
        sync_broker_account_snapshot(db, conn, adapter)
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


@router.post("/{conn_id}/sync-account")
def sync_broker_account(conn_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Synchronizes confirmed profile, funds, margin, holdings, orders, positions, and trades for this trader's broker."""
    conn = db.query(BrokerConnection).filter(BrokerConnection.id == conn_id, BrokerConnection.user_id == current_user.id).first()
    if not conn or conn.broker_name == "SIMULATED":
        raise HTTPException(status_code=404, detail="Live broker connection not found.")
    if _is_connection_expired(conn):
        raise HTTPException(status_code=401, detail="Broker session expired. Click Reconnect Account to sign in again.")
    creds = vault.decrypt_json(conn.encrypted_credentials) if conn.encrypted_credentials else {}
    adapter = get_live_broker_adapter(conn.broker_name, creds, sandbox_mode=conn.sandbox_mode)
    ver = adapter.verify_session()
    if not ver.get("connected"):
        conn.status = "AUTH_FAILED"
        conn.is_enabled = False
        db.commit()
        raise HTTPException(status_code=401, detail=ver.get("message") or "Broker session invalid or expired. Please reconnect.")
    conn.account_funds_json = ver.get("funds") or conn.account_funds_json
    snapshot = sync_broker_account_snapshot(db, conn, adapter)
    db.add(AuditLog(user_id=current_user.id, action="BROKER_ACCOUNT_SYNCED", resource=conn.broker_name))
    db.commit()
    db.refresh(conn)
    return {"connection": _serialize_connection(conn), "snapshot": snapshot}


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
    conn.account_name = ""
    conn.sebi_compliance_verified = False
    conn.static_ip_verified = False
    conn.token_expires_at = None
    conn.permissions_json = dict(DEFAULT_PERMISSIONS)
    conn.authorized_segments_json = []
    conn.account_funds_json = {}
    conn.synced_snapshot_json = {}
    db.query(Holding).filter(
        Holding.user_id == current_user.id,
        Holding.execution_mode == "LIVE",
        Holding.is_simulated == False,
    ).delete()
    db.add(AuditLog(user_id=current_user.id, action="BROKER_REVOKED", resource=conn.broker_name))
    db.commit()
    return {"status": "REVOKED", "is_enabled": False}
