from datetime import datetime
from urllib.parse import parse_qs, urlparse
import httpx
from fastapi.testclient import TestClient

from app.api.admin import run_safe_broker_readiness_test
from app.api.auth import _provision_user_workspace
from app.api.brokers import complete_official_oauth_callback
from app.core.config import get_settings
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.analytics import BrokerAppConfig, BrokerConnection
from app.models.user import User


def _create_user_with_token(db_session, username: str, role: str) -> tuple[User, dict[str, str]]:
    user = User(
        username=username,
        email=f"{username}@example.com",
        full_name=f"{username} Name",
        password_hash=hash_password("Pass1234!"),
        role=role,
        is_active=True,
        is_demo=False,
        onboarding_completed=True,
    )
    db_session.add(user)
    db_session.flush()
    _provision_user_workspace(db_session, user, is_demo=False)
    db_session.commit()
    db_session.refresh(user)
    tok = create_access_token(str(user.id), {"username": user.username, "tv": user.token_version})
    return user, {"Authorization": f"Bearer {tok}"}


def test_admin_endpoints_reject_trader_and_public_catalog_hides_secrets(db_session):
    client = TestClient(app)
    _, trader_headers = _create_user_with_token(db_session, "qa_plain_trader", "TRADER")

    # Non-admin traders MUST be blocked from all admin/developer & raw compliance routes
    for method, path, body in [
        ("GET", "/api/admin/brokers/wizard", None),
        ("GET", "/api/admin/system-config", None),
        ("GET", "/api/admin/diagnostics", None),
        ("POST", "/api/admin/brokers/ZERODHA_KITE/verify-docs", {"acknowledged_costs_and_permissions": True}),
        ("POST", "/api/admin/brokers/ZERODHA_KITE/credentials", {"api_key": "abc", "api_secret": "xyz"}),
        ("POST", "/api/market/simulate-interruption?interrupted=true", None),
        ("POST", "/api/brokers/connect", {"broker_name": "DHAN", "client_id": "123", "credentials": {}}),
    ]:
        resp = client.request(method, path, headers=trader_headers, json=body)
        assert resp.status_code == 403, f"Expected 403 for {method} {path}, got {resp.status_code}"

    # Public broker catalog never reveals secrets, api keys, or redirect URIs
    cat = client.get("/api/brokers/catalog")
    assert cat.status_code == 200
    data = cat.json()
    assert len(data["brokers"]) >= 5
    for b in data["brokers"]:
        assert "api_key" not in b and "api_secret" not in b and "redirect_uri" not in b
        assert "individual_fields" not in b and "callback_url" not in b
        assert "status" in b and "status_label" in b and "can_connect" in b


def test_admin_bootstrap_and_one_time_wizard_with_safe_non_financial_test(db_session):
    client = TestClient(app)
    cfg = get_settings()
    prev_secret = cfg.ADMIN_BOOTSTRAP_SECRET
    cfg.ADMIN_BOOTSTRAP_SECRET = "SuperBootstrapSecret123!"
    try:
        # Bad bootstrap secret rejected
        bad = client.post(
            "/api/auth/admin-bootstrap",
            json={
                "username": "firstadmin",
                "email": "admin@tradepulse.local",
                "password": "StrongAdmin99!",
                "bootstrap_secret": "wrong-secret-key",
            },
        )
        assert bad.status_code == 403

        # Valid bootstrap creates first ADMIN cleanly when none exists
        ok = client.post(
            "/api/auth/admin-bootstrap",
            json={
                "username": "firstadmin",
                "email": "admin@tradepulse.local",
                "password": "StrongAdmin99!",
                "bootstrap_secret": "SuperBootstrapSecret123!",
            },
        )
        assert ok.status_code == 201, ok.text
        admin_token = ok.json()["access_token"]
        assert ok.json()["user"]["role"] == "ADMIN"
        admin_headers = {"Authorization": f"Bearer {admin_token}"}

        # Second bootstrap attempt blocked permanently once an admin exists
        second = client.post(
            "/api/auth/admin-bootstrap",
            json={
                "username": "secondadmin",
                "email": "admin2@tradepulse.local",
                "password": "StrongAdmin99!",
                "bootstrap_secret": "SuperBootstrapSecret123!",
            },
        )
        assert second.status_code == 403
    finally:
        cfg.ADMIN_BOOTSTRAP_SECRET = prev_secret

    # Run Wizard Step 1 -> Step 2 -> Step 3 -> Step 4
    r1 = client.post(
        "/api/admin/brokers/ZERODHA_KITE/verify-docs",
        headers=admin_headers,
        json={"acknowledged_costs_and_permissions": True},
    )
    assert r1.status_code == 200
    assert r1.json()["docs_verified"] is True

    r2 = client.post(
        "/api/admin/brokers/ZERODHA_KITE/credentials",
        headers=admin_headers,
        json={
            "api_key": "kite-live-app-key-987",
            "api_secret": "kite-super-secret-value",
            "redirect_uri": "https://trade-pulse-green.vercel.app/api/brokers/callback/ZERODHA_KITE",
        },
    )
    assert r2.status_code == 200
    assert r2.json()["credentials_validated"] is True
    assert "kite-super-secret-value" not in r2.text
    assert r2.json()["api_key_masked"].startswith("kit")

    # Invalid static IP rejected cleanly
    bad_ip = client.post(
        "/api/admin/brokers/ZERODHA_KITE/compliance",
        headers=admin_headers,
        json={"static_ip_address": "not-an-ip", "static_ip_verified": True, "algo_id": "99999", "sebi_compliance_verified": True},
    )
    assert bad_ip.status_code == 400

    r3 = client.post(
        "/api/admin/brokers/ZERODHA_KITE/compliance",
        headers=admin_headers,
        json={"static_ip_address": "203.0.113.42", "static_ip_verified": True, "algo_id": "ALGO77", "sebi_compliance_verified": True},
    )
    assert r3.status_code == 200
    assert r3.json()["sebi_compliance_verified"] is True
    assert r3.json()["static_ip_verified"] is True

    # Cannot enable for traders before safe connection test passes
    premature_toggle = client.post(
        "/api/admin/brokers/ZERODHA_KITE/toggle",
        headers=admin_headers,
        json={"enabled": True},
    )
    assert premature_toggle.status_code == 400

    # Safe read-only test via MockTransport (zero financial orders placed)
    def kite_safe_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/user/margins"):
            return httpx.Response(200, json={"data": {"equity": {"net": 215000.0, "available": {"live_balance": 210000.0, "collateral": 5000.0}, "utilised": {"debits": 0.0}}}})
        return httpx.Response(200, json={"status": "ok"})

    mock_http = httpx.Client(transport=httpx.MockTransport(kite_safe_handler))
    app_cfg = db_session.query(BrokerAppConfig).filter(BrokerAppConfig.broker_name == "ZERODHA_KITE").first()
    safe_report = run_safe_broker_readiness_test(
        app_cfg,
        default_callback="https://trade-pulse-green.vercel.app/api/brokers/callback/ZERODHA_KITE",
        test_access_token="daily-read-only-tok",
        http_client=mock_http,
    )
    assert safe_report["passed"] is True
    assert safe_report["financial_orders_sent"] == 0
    assert safe_report["session_read_only_check"]["funds_available"] == 210000.0

    # Mark safe test passed and enable for traders via API
    app_cfg.safe_test_passed = True
    app_cfg.readiness_status = "READY"
    db_session.commit()

    enabled_res = client.post(
        "/api/admin/brokers/ZERODHA_KITE/toggle",
        headers=admin_headers,
        json={"enabled": True},
    )
    assert enabled_res.status_code == 200
    assert enabled_res.json()["is_enabled_for_traders"] is True

    # Public catalog now shows Zerodha ready for non-technical login
    cat = client.get("/api/brokers/catalog").json()
    kite_entry = next(b for b in cat["brokers"] if b["broker_name"] == "ZERODHA_KITE")
    assert kite_entry["status"] == "READY_TO_CONNECT"
    assert kite_entry["can_connect"] is True

    # Step 5: Trader clicks "Connect Trading Account" on login screen -> official OAuth redirect -> handoff login
    start_res = client.post(
        "/api/brokers/oauth/start",
        json={"broker_name": "ZERODHA_KITE", "flow_intent": "login", "return_origin": "http://localhost:5173"},
    )
    assert start_res.status_code == 200
    oauth_url = start_res.json()["oauth_url"]
    assert oauth_url.startswith("https://kite.zerodha.com/connect/login?v=3&api_key=kite-live-app-key-987")
    cookie_state = start_res.cookies.get("tp_oauth_state")
    assert cookie_state

    def kite_oauth_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/session/token"):
            return httpx.Response(200, json={"data": {"access_token": "real-daily-access-token", "user_id": "ZK8899"}})
        if request.url.path.endswith("/user/margins"):
            return httpx.Response(200, json={"data": {"equity": {"net": 325000.0, "available": {"live_balance": 325000.0, "collateral": 0.0}, "utilised": {"debits": 0.0}}}})
        return httpx.Response(404)

    cb_result = complete_official_oauth_callback(
        broker_name="ZERODHA_KITE",
        params={"request_token": "req-tok-xyz", "status": "success"},
        cookie_state=cookie_state,
        default_frontend_origin="http://localhost:5173",
        default_callback_url="https://trade-pulse-green.vercel.app/api/brokers/callback/ZERODHA_KITE",
        db=db_session,
        http_client=httpx.Client(transport=httpx.MockTransport(kite_oauth_handler)),
    )
    assert cb_result["ok"] is True
    parsed = urlparse(cb_result["redirect_url"])
    qs = parse_qs(parsed.query)
    handoff_code = qs["broker_handoff"][0]

    # Swap single-use handoff code for JWT session
    handoff_resp = client.post("/api/auth/broker-handoff", json={"code": handoff_code})
    assert handoff_resp.status_code == 200, handoff_resp.text
    h_data = handoff_resp.json()
    assert h_data["user"]["role"] == "TRADER"
    assert h_data["broker_name"] == "ZERODHA_KITE"
    trader_tok_headers = {"Authorization": f"Bearer {h_data['access_token']}"}

    # Reusing the handoff code fails cleanly
    replay = client.post("/api/auth/broker-handoff", json={"code": handoff_code})
    assert replay.status_code == 400

    # Verify trader's BrokerConnection exists & funds synced
    conns = client.get("/api/brokers/connections", headers=trader_tok_headers).json()
    zk = next(c for c in conns if c["broker_name"] == "ZERODHA_KITE")
    assert zk["status"] == "CONNECTED"
    assert zk["account_funds"]["available_balance"] == 325000.0

    # Admin System Config & Diagnostics check
    sys_upd = client.put(
        "/api/admin/system-config",
        headers=admin_headers,
        json={"market_data_provider": "YAHOO_FINANCE", "market_data_stale_seconds": 45},
    )
    assert sys_upd.status_code == 200
    assert sys_upd.json()["market_data_provider"] == "YAHOO_FINANCE"

    diag = client.get("/api/admin/diagnostics", headers=admin_headers)
    assert diag.status_code == 200
    assert diag.json()["server"]["secrets_valid"] is True
    assert len(diag.json()["audit_logs"]) > 0
