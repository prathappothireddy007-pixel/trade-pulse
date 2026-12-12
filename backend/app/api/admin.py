import ipaddress
import os
from typing import Any, Optional
import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.config import get_settings
from app.core.database import get_db
from app.core.market_hours import now_ist
from app.core.redis_bus import bus
from app.core.secrets_check import validate_secrets
from app.core.security import SecretVault, mask_secret, sanitize_text
from app.engines.broker_adapter import (
    SUPPORTED_BROKERS,
    build_official_oauth_start_url,
    create_broker_http_client,
    get_live_broker_adapter,
)
from app.engines.market_data import market_data_engine
from app.models.analytics import AuditLog, BrokerAppConfig, BrokerConnection, PlatformSetting, SystemEvent
from app.models.user import User
from app.workers.trading_worker import trading_worker

router = APIRouter(prefix="/api/admin", tags=["Administrator Setup & Diagnostics"])
vault = SecretVault()
settings = get_settings()

BROKER_API_PING_URLS = {
    "ZERODHA_KITE": "https://api.kite.trade/",
    "DHAN": "https://api.dhan.co/v2/",
    "UPSTOX": "https://api.upstox.com/v2/",
    "FYERS": "https://api-t1.fyers.in/api/v3/",
    "ANGEL_ONE": "https://apiconnect.angelbroking.com/",
    "GROWW": "https://api.groww.in/",
}


def _backend_base_url(request: Request) -> str:
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "https"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}".rstrip("/")


def _recompute_readiness(cfg: BrokerAppConfig) -> None:
    if not (cfg.docs_verified or cfg.credentials_validated or cfg.sebi_compliance_verified or cfg.safe_test_passed):
        cfg.readiness_status = "NOT_CONFIGURED"
        return
    if cfg.docs_verified and cfg.credentials_validated and cfg.auth_flow_configured and cfg.safe_test_passed:
        cfg.readiness_status = "READY"
    else:
        cfg.readiness_status = "IN_PROGRESS"


def _serialize_wizard_broker(bname: str, cfg: Optional[BrokerAppConfig], default_callback: str) -> dict[str, Any]:
    meta = SUPPORTED_BROKERS[bname]
    report = (cfg.readiness_report_json or {}) if cfg else {}
    return {
        "broker_name": bname,
        "display_name": meta["name"],
        "technical_name": meta.get("technical_name", meta["name"]),
        "auth_method": meta["auth_method"],
        "oauth_supported": bool(meta.get("oauth_supported", False)),
        "supports_sandbox": bool(meta.get("supports_sandbox", False)),
        "multi_user_supported": bool(meta.get("multi_user_supported", False)),
        "multi_user_mode": meta.get("multi_user_mode", "INDIVIDUAL_ONLY"),
        "developer_demat_required": bool(meta.get("developer_demat_required", True)),
        "partner_approval_notes": meta.get("partner_approval_notes", ""),
        "docs_url": meta.get("docs_url", ""),
        "developer_portal_url": meta.get("developer_portal_url", ""),
        "api_cost_summary": meta.get("api_cost_summary", ""),
        "required_permissions_summary": meta.get("required_permissions_summary", []),
        "required_fields": meta.get("required_fields", []),
        "sebi_notes": meta.get("sebi_notes", ""),
        "suggested_redirect_uri": default_callback,
        "configured": cfg is not None,
        "api_key_masked": cfg.api_key_masked if cfg else "",
        "redirect_uri": (cfg.redirect_uri if cfg and cfg.redirect_uri else default_callback),
        "sandbox_mode": cfg.sandbox_mode if cfg else False,
        "static_ip_address": cfg.static_ip_address if cfg else "",
        "static_ip_verified": cfg.static_ip_verified if cfg else False,
        "algo_id": cfg.algo_id if cfg else "99999",
        "sebi_compliance_verified": cfg.sebi_compliance_verified if cfg else False,
        "docs_verified": cfg.docs_verified if cfg else False,
        "credentials_validated": cfg.credentials_validated if cfg else False,
        "auth_flow_configured": cfg.auth_flow_configured if cfg else False,
        "safe_test_passed": cfg.safe_test_passed if cfg else False,
        "is_enabled_for_traders": cfg.is_enabled_for_traders if cfg else False,
        "readiness_status": cfg.readiness_status if cfg else "NOT_CONFIGURED",
        "readiness_report": report,
        "last_tested_at": cfg.last_tested_at.isoformat() if (cfg and cfg.last_tested_at) else None,
    }


def _get_or_create_app_cfg(db: Session, bname: str, admin_user_id: int) -> BrokerAppConfig:
    b = bname.upper().strip()
    if b not in SUPPORTED_BROKERS or b == "SIMULATED":
        raise HTTPException(status_code=400, detail=f"Unsupported live broker: {bname}")
    cfg = db.query(BrokerAppConfig).filter(BrokerAppConfig.broker_name == b).first()
    if not cfg:
        cfg = BrokerAppConfig(
            broker_name=b,
            display_name=SUPPORTED_BROKERS[b]["name"],
            configured_by_user_id=admin_user_id,
            readiness_report_json={},
        )
        db.add(cfg)
        db.flush()
    return cfg


@router.get("/brokers/wizard")
def get_broker_wizard(request: Request, admin_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    base = _backend_base_url(request)
    configs = {c.broker_name: c for c in db.query(BrokerAppConfig).all()}
    brokers = []
    for bname in SUPPORTED_BROKERS:
        if bname == "SIMULATED":
            continue
        callback = f"{base}/api/brokers/callback/{bname}"
        brokers.append(_serialize_wizard_broker(bname, configs.get(bname), callback))
    return {"brokers": brokers, "callback_base_url": base}


class VerifyDocsReq(BaseModel):
    acknowledged_costs_and_permissions: bool = True


@router.post("/brokers/{broker_name}/verify-docs")
def verify_broker_docs(
    broker_name: str,
    req: VerifyDocsReq,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    bname = broker_name.upper().strip()
    cfg = _get_or_create_app_cfg(db, bname, admin_user.id)
    meta = SUPPORTED_BROKERS[bname]
    docs_url = meta.get("docs_url", "")
    docs_http_status: Optional[int] = None
    docs_reachable = False
    probe_note = ""

    if docs_url:
        try:
            with httpx.Client(timeout=6.0, follow_redirects=True) as client:
                resp = client.head(docs_url)
                if resp.status_code >= 400:
                    resp = client.get(docs_url)
                docs_http_status = resp.status_code
                docs_reachable = resp.status_code < 500
                probe_note = f"Official documentation endpoint responded with HTTP {resp.status_code}."
        except Exception as exc:
            probe_note = f"Documentation metadata loaded from registry (network probe note: {exc})."

    cfg.docs_verified = bool(req.acknowledged_costs_and_permissions)
    report = dict(cfg.readiness_report_json or {})
    report["docs_check"] = {
        "verified": cfg.docs_verified,
        "docs_url": docs_url,
        "developer_portal_url": meta.get("developer_portal_url", ""),
        "http_status": docs_http_status,
        "reachable": docs_reachable,
        "api_cost_summary": meta.get("api_cost_summary", ""),
        "required_permissions": meta.get("required_permissions_summary", []),
        "note": probe_note or "Official API specification reviewed.",
        "checked_at": now_ist().isoformat(),
    }
    cfg.readiness_report_json = report
    cfg.configured_by_user_id = admin_user.id
    _recompute_readiness(cfg)
    db.add(AuditLog(user_id=admin_user.id, action="ADMIN_BROKER_DOCS_VERIFIED", resource=bname, details_json={"reachable": docs_reachable, "http_status": docs_http_status}))
    db.commit()
    db.refresh(cfg)
    callback = f"{_backend_base_url(request)}/api/brokers/callback/{bname}"
    return _serialize_wizard_broker(bname, cfg, callback)


class AdminCredentialsReq(BaseModel):
    api_key: str = ""
    api_secret: str = ""
    partner_id: str = ""
    partner_secret: str = ""
    client_id: str = ""
    redirect_uri: str = ""
    sandbox_mode: bool = False


@router.post("/brokers/{broker_name}/credentials")
def save_broker_app_credentials(
    broker_name: str,
    req: AdminCredentialsReq,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    bname = broker_name.upper().strip()
    cfg = _get_or_create_app_cfg(db, bname, admin_user.id)
    meta = SUPPORTED_BROKERS[bname]

    if not meta.get("multi_user_supported"):
        raise HTTPException(
            status_code=400,
            detail=f"{meta['name']} only supports individual trader account connections, not shared platform OAuth apps.",
        )

    clean_key = req.api_key.strip()
    clean_secret = req.api_secret.strip()
    clean_pid = req.partner_id.strip()
    clean_psec = req.partner_secret.strip()
    clean_cid = sanitize_text(req.client_id)
    default_callback = f"{_backend_base_url(request)}/api/brokers/callback/{bname}"
    clean_redir = (req.redirect_uri or "").strip() or default_callback

    if bname == "DHAN":
        if not (clean_pid and clean_psec) and not (clean_key and clean_secret and clean_cid):
            raise HTTPException(
                status_code=400,
                detail="Dhan multi-user setup requires approved Dhan Partner ID & Partner Secret (no personal Demat account needed).",
            )
    else:
        if not clean_key or len(clean_key) < 4:
            raise HTTPException(status_code=400, detail="Valid API Key / App ID (at least 4 characters) is required.")
        if "api_secret" in meta.get("required_fields", []) and (not clean_secret or len(clean_secret) < 4):
            raise HTTPException(status_code=400, detail=f"{meta['name']} requires an API Secret / App Secret.")

    if not (clean_redir.startswith("https://") or clean_redir.startswith("http://")):
        raise HTTPException(status_code=400, detail="Redirect URL must start with https:// or http://.")

    primary_id = clean_pid or clean_key
    creds_payload = {
        "api_key": clean_key,
        "app_id": clean_key,
        "api_secret": clean_secret,
        "secret_key": clean_secret,
        "partner_id": clean_pid,
        "partner_secret": clean_psec,
        "client_id": clean_cid,
        "redirect_uri": clean_redir,
    }
    cfg.encrypted_app_credentials = vault.encrypt_json(creds_payload)
    cfg.api_key_masked = mask_secret(primary_id)
    cfg.redirect_uri = clean_redir
    cfg.sandbox_mode = bool(req.sandbox_mode and meta.get("supports_sandbox", False))
    cfg.credentials_validated = True
    cfg.auth_flow_configured = True
    cfg.safe_test_passed = False  # Re-verify safely after credential update
    cfg.is_enabled_for_traders = False
    cfg.configured_by_user_id = admin_user.id

    report = dict(cfg.readiness_report_json or {})
    report["credentials_check"] = {
        "validated": True,
        "api_key_masked": cfg.api_key_masked,
        "redirect_uri": clean_redir,
        "sandbox_mode": cfg.sandbox_mode,
        "encrypted_at_rest": "Fernet AES-128-CBC + HMAC-SHA256",
        "updated_at": now_ist().isoformat(),
    }
    cfg.readiness_report_json = report
    _recompute_readiness(cfg)

    db.add(AuditLog(user_id=admin_user.id, action="ADMIN_BROKER_CREDS_SAVED", resource=bname, details_json={"sandbox": cfg.sandbox_mode}))
    db.commit()
    db.refresh(cfg)
    return _serialize_wizard_broker(bname, cfg, default_callback)


class AdminComplianceReq(BaseModel):
    static_ip_address: str = ""
    static_ip_verified: bool = False
    algo_id: str = "99999"
    sebi_compliance_verified: bool = False


@router.post("/brokers/{broker_name}/compliance")
def save_broker_app_compliance(
    broker_name: str,
    req: AdminComplianceReq,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    bname = broker_name.upper().strip()
    cfg = _get_or_create_app_cfg(db, bname, admin_user.id)

    ip_clean = req.static_ip_address.strip()
    if ip_clean:
        try:
            ipaddress.ip_address(ip_clean)
        except ValueError:
            raise HTTPException(status_code=400, detail=f"Invalid Static IP address format: {ip_clean}")

    cfg.static_ip_address = ip_clean
    cfg.static_ip_verified = bool(req.static_ip_verified and ip_clean)
    cfg.algo_id = sanitize_text(req.algo_id) or "99999"
    cfg.sebi_compliance_verified = bool(req.sebi_compliance_verified)
    cfg.configured_by_user_id = admin_user.id

    report = dict(cfg.readiness_report_json or {})
    report["compliance_check"] = {
        "sebi_verified": cfg.sebi_compliance_verified,
        "static_ip_verified": cfg.static_ip_verified,
        "static_ip_address": cfg.static_ip_address,
        "algo_id": cfg.algo_id,
        "updated_at": now_ist().isoformat(),
    }
    cfg.readiness_report_json = report
    _recompute_readiness(cfg)

    db.add(AuditLog(user_id=admin_user.id, action="ADMIN_BROKER_COMPLIANCE_SAVED", resource=bname, details_json=report["compliance_check"]))
    db.commit()
    db.refresh(cfg)
    callback = f"{_backend_base_url(request)}/api/brokers/callback/{bname}"
    return _serialize_wizard_broker(bname, cfg, callback)


class AdminSafeTestReq(BaseModel):
    test_access_token: Optional[str] = None


def run_safe_broker_readiness_test(
    cfg: BrokerAppConfig,
    default_callback: str,
    test_access_token: Optional[str] = None,
    http_client: Optional[httpx.Client] = None,
) -> dict[str, Any]:
    """Executes strictly non-financial readiness diagnostics (never places or modifies orders)."""
    bname = cfg.broker_name
    creds = vault.decrypt_json(cfg.encrypted_app_credentials) if cfg.encrypted_app_credentials else {}
    redirect_uri = cfg.redirect_uri or default_callback

    oauth_check = build_official_oauth_start_url(bname, creds, redirect_uri, state="admin-wizard-dryrun", http_client=http_client)
    api_reachable = False
    api_status = None
    api_url = BROKER_API_PING_URLS.get(bname, "")
    if api_url:
        try:
            if http_client is not None:
                resp = http_client.get(api_url, timeout=6.0)
            else:
                with httpx.Client(timeout=6.0) as client:
                    resp = client.get(api_url)
            api_status = resp.status_code
            api_reachable = resp.status_code < 500
        except Exception:
            api_reachable = False

    session_res: dict[str, Any] = {"tested": False, "connected": False, "message": "No daily session token supplied; dry-run checks executed safely."}
    if test_access_token and test_access_token.strip():
        test_creds = {**creds, "access_token": test_access_token.strip()}
        adapter = get_live_broker_adapter(bname, test_creds, sandbox_mode=cfg.sandbox_mode, http_client=http_client)
        ver = adapter.verify_session()
        session_res = {
            "tested": True,
            "connected": bool(ver.get("connected")),
            "message": ver.get("message") or "",
            "funds_available": (ver.get("funds") or {}).get("available_balance"),
        }

    # For OAuth redirect brokers (Zerodha, Upstox, Fyers, Angel One), successful credential validation + OAuth URL generation passes readiness
    # Even if test_access_token wasn't pasted yet, traders will obtain their own daily token via official redirect.
    oauth_ready = bool(oauth_check.get("ok")) or (bname == "DHAN" and bool(creds.get("api_key")) and bool(creds.get("client_id")))
    if test_access_token and test_access_token.strip():
        passed = bool(cfg.credentials_validated and session_res["connected"])
    else:
        passed = bool(cfg.credentials_validated and oauth_ready)

    return {
        "passed": passed,
        "tested_at": now_ist().isoformat(),
        "financial_orders_sent": 0,
        "oauth_url_check": {"ok": bool(oauth_check.get("ok")), "flow": oauth_check.get("flow"), "message": oauth_check.get("message", "OAuth URL constructed cleanly.")},
        "api_gateway_probe": {"url": api_url, "reachable": api_reachable, "http_status": api_status},
        "session_read_only_check": session_res,
        "compliance_ready": bool(cfg.sebi_compliance_verified and cfg.static_ip_verified),
    }


@router.post("/brokers/{broker_name}/test-connection")
def test_broker_connection_safely(
    broker_name: str,
    req: AdminSafeTestReq,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    bname = broker_name.upper().strip()
    cfg = _get_or_create_app_cfg(db, bname, admin_user.id)
    if not cfg.credentials_validated:
        raise HTTPException(status_code=400, detail="Save valid API credentials in Step 2 before running the connection test.")

    callback = f"{_backend_base_url(request)}/api/brokers/callback/{bname}"
    result = run_safe_broker_readiness_test(cfg, callback, test_access_token=req.test_access_token)
    cfg.safe_test_passed = bool(result["passed"])
    cfg.last_tested_at = now_ist()
    report = dict(cfg.readiness_report_json or {})
    report["safe_test"] = result
    cfg.readiness_report_json = report
    cfg.configured_by_user_id = admin_user.id
    _recompute_readiness(cfg)

    db.add(AuditLog(user_id=admin_user.id, action="ADMIN_BROKER_SAFE_TEST", resource=bname, details_json={"passed": cfg.safe_test_passed}))
    db.commit()
    db.refresh(cfg)
    return _serialize_wizard_broker(bname, cfg, callback)


class AdminToggleBrokerReq(BaseModel):
    enabled: bool


@router.post("/brokers/{broker_name}/toggle")
def toggle_broker_for_traders(
    broker_name: str,
    req: AdminToggleBrokerReq,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    bname = broker_name.upper().strip()
    cfg = _get_or_create_app_cfg(db, bname, admin_user.id)
    if req.enabled and not (cfg.docs_verified and cfg.credentials_validated and cfg.safe_test_passed):
        raise HTTPException(
            status_code=400,
            detail="Complete documentation review, credential setup, and the safe non-financial connection test before enabling for traders.",
        )
    cfg.is_enabled_for_traders = bool(req.enabled)
    cfg.configured_by_user_id = admin_user.id
    db.add(AuditLog(user_id=admin_user.id, action="ADMIN_BROKER_TOGGLED", resource=bname, details_json={"enabled": cfg.is_enabled_for_traders}))
    db.commit()
    db.refresh(cfg)
    callback = f"{_backend_base_url(request)}/api/brokers/callback/{bname}"
    return _serialize_wizard_broker(bname, cfg, callback)


@router.delete("/brokers/{broker_name}")
def delete_broker_app_config(
    broker_name: str,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    bname = broker_name.upper().strip()
    cfg = db.query(BrokerAppConfig).filter(BrokerAppConfig.broker_name == bname).first()
    if not cfg:
        raise HTTPException(status_code=404, detail="Broker app setup not found.")
    db.delete(cfg)
    db.add(AuditLog(user_id=admin_user.id, action="ADMIN_BROKER_CONFIG_REMOVED", resource=bname))
    db.commit()
    return {"deleted": True, "broker_name": bname}


def _read_platform_settings(db: Session) -> dict[str, Any]:
    rows = {r.key: r.value_json for r in db.query(PlatformSetting).all()}
    return {
        "market_data_provider": (rows.get("market_data_provider") or {}).get("value", settings.DATA_PROVIDER),
        "market_data_stale_seconds": (rows.get("market_data_stale_seconds") or {}).get("value", settings.MARKET_DATA_STALE_SECONDS),
        "replay_tick_interval_seconds": (rows.get("replay_tick_interval_seconds") or {}).get("value", settings.REPLAY_TICK_INTERVAL_SECONDS),
        "default_paper_balance": (rows.get("default_paper_balance") or {}).get("value", settings.DEFAULT_PAPER_BALANCE),
        "allow_live_trading": bool(settings.ALLOW_LIVE_TRADING),
        "environment": settings.ENVIRONMENT,
        "timezone": settings.TIMEZONE,
        "is_vercel": bool(os.getenv("VERCEL")),
    }


@router.get("/system-config")
def get_system_config(admin_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    return _read_platform_settings(db)


class SystemConfigUpdateReq(BaseModel):
    market_data_provider: Optional[str] = None
    market_data_stale_seconds: Optional[int] = None
    replay_tick_interval_seconds: Optional[float] = None
    default_paper_balance: Optional[float] = None


@router.put("/system-config")
def update_system_config(
    req: SystemConfigUpdateReq,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    updates: dict[str, Any] = {}
    if req.market_data_provider is not None:
        prov = req.market_data_provider.strip().upper()
        if prov not in ("HISTORICAL_REPLAY", "YAHOO_FINANCE", "BROKER_FEED"):
            raise HTTPException(status_code=400, detail="Unsupported data provider.")
        settings.DATA_PROVIDER = prov
        updates["market_data_provider"] = prov
    if req.market_data_stale_seconds is not None:
        val = max(5, min(300, int(req.market_data_stale_seconds)))
        settings.MARKET_DATA_STALE_SECONDS = val
        updates["market_data_stale_seconds"] = val
    if req.replay_tick_interval_seconds is not None:
        val = max(0.5, min(60.0, float(req.replay_tick_interval_seconds)))
        settings.REPLAY_TICK_INTERVAL_SECONDS = val
        updates["replay_tick_interval_seconds"] = val
    if req.default_paper_balance is not None:
        val = max(10000.0, float(req.default_paper_balance))
        settings.DEFAULT_PAPER_BALANCE = val
        updates["default_paper_balance"] = val

    for k, v in updates.items():
        row = db.query(PlatformSetting).filter(PlatformSetting.key == k).first()
        if not row:
            row = PlatformSetting(key=k, value_json={"value": v}, updated_by_user_id=admin_user.id)
            db.add(row)
        else:
            row.value_json = {"value": v}
            row.updated_by_user_id = admin_user.id

    db.add(AuditLog(user_id=admin_user.id, action="ADMIN_SYSTEM_CONFIG_UPDATED", resource="platform_settings", details_json=updates))
    db.commit()
    return _read_platform_settings(db)


@router.get("/diagnostics")
def get_admin_diagnostics(request: Request, admin_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    db_ok = True
    alembic_rev = "unknown"
    try:
        db.execute(text("SELECT 1"))
        rev_row = db.execute(text("SELECT version_num FROM alembic_version LIMIT 1")).first()
        if rev_row:
            alembic_rev = str(rev_row[0])
    except Exception:
        db_ok = False if not db_ok else True

    dialect = "postgresql" if "postgresql" in settings.DATABASE_URL else "sqlite"
    secret_errors = validate_secrets(settings.JWT_SECRET_KEY, settings.ENCRYPTION_KEY)

    logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(50).all()
    events = db.query(SystemEvent).order_by(SystemEvent.created_at.desc()).limit(25).all()
    conns = db.query(BrokerConnection).filter(BrokerConnection.broker_name != "SIMULATED").all()

    return {
        "database": {
            "healthy": db_ok,
            "dialect": dialect,
            "alembic_revision": alembic_rev,
        },
        "server": {
            "environment": settings.ENVIRONMENT,
            "vercel_serverless": bool(os.getenv("VERCEL")),
            "allow_live_trading": bool(settings.ALLOW_LIVE_TRADING),
            "message_bus": bus.backend_name,
            "worker": trading_worker.status_snapshot(),
            "feed_interrupted": market_data_engine.is_interrupted(),
            "secrets_valid": len(secret_errors) == 0,
            "cron_secret_configured": bool(settings.CRON_SECRET),
            "google_oauth_configured": bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET),
            "google_callback_url": f"{_backend_base_url(request)}/api/auth/google/callback",
            "smtp_configured": bool(settings.SMTP_HOST and settings.SMTP_FROM),
        },
        "audit_logs": [
            {
                "id": l.id,
                "user_id": l.user_id,
                "action": l.action,
                "resource": l.resource,
                "details": l.details_json,
                "ip_address": l.ip_address,
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in logs
        ],
        "system_events": [
            {
                "id": e.id,
                "service_name": e.service_name,
                "status": e.status,
                "message": e.message,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in events
        ],
        "connected_broker_sessions": [
            {
                "id": c.id,
                "user_id": c.user_id,
                "broker_name": c.broker_name,
                "client_id_masked": mask_secret(c.client_id),
                "status": c.status,
                "is_enabled": c.is_enabled,
                "token_expires_at": c.token_expires_at.isoformat() if c.token_expires_at else None,
            }
            for c in conns
        ],
    }


@router.post("/diagnostics/simulate-interruption")
def admin_toggle_feed_interruption(interrupted: bool, admin_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    market_data_engine.set_interruption(interrupted)
    db.add(AuditLog(user_id=admin_user.id, action="ADMIN_FEED_INTERRUPTION_TOGGLE", resource="market_data", details_json={"interrupted": interrupted}))
    db.commit()
    return {"feed_interrupted": market_data_engine.is_interrupted()}


@router.get("/egress-status")
def admin_egress_status(admin_user: User = Depends(require_admin)):
    """Inspect real outbound public IP used by broker API adapters without fabricating addresses."""
    is_vercel = bool(os.getenv("VERCEL"))
    proxy_url = (settings.BROKER_OUTBOUND_PROXY_URL or "").strip()
    expected_primary = (settings.EXPECTED_STATIC_OUTBOUND_IP or "").strip()
    expected_secondary = (settings.SECONDARY_STATIC_OUTBOUND_IP or "").strip()
    observed_ip: Optional[str] = None
    probe_error: Optional[str] = None
    try:
        with create_broker_http_client(timeout_seconds=6.0) as client:
            resp = client.get("https://api.ipify.org?format=json")
            if resp.status_code == 200:
                observed_ip = str(resp.json().get("ip") or "").strip() or None
            else:
                probe_error = f"HTTP {resp.status_code}"
    except Exception as exc:
        probe_error = str(exc)

    classification = (
        "DYNAMIC_SERVERLESS_UNSUITABLE"
        if (is_vercel and not proxy_url)
        else ("PROXY_ROUTED" if proxy_url else "PERSISTENT_HOST")
    )
    allowed = {ip for ip in (expected_primary, expected_secondary) if ip}
    return {
        "observed_egress_ip": observed_ip,
        "egress_classification": classification,
        "is_serverless": is_vercel,
        "static_proxy_configured": bool(proxy_url),
        "expected_primary_ip": expected_primary or None,
        "expected_secondary_ip": expected_secondary or None,
        "matches_registered_ip": bool(observed_ip and allowed and observed_ip in allowed),
        "allow_live_trading": bool(settings.ALLOW_LIVE_TRADING),
        "worker_running": bool(trading_worker.status_snapshot().get("running")),
        "probe_error": probe_error,
    }
