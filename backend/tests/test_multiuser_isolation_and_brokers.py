from datetime import timedelta
from urllib.parse import parse_qs, urlparse
import httpx
from fastapi.testclient import TestClient

from app.api.brokers import complete_official_oauth_callback, sync_broker_account_snapshot
from app.core.market_hours import now_ist
from app.core.security import SecretVault, create_access_token, hash_password
from app.engines.broker_adapter import (
    GrowwTradingAdapter,
    build_official_oauth_start_url,
    exchange_official_oauth_callback,
    generate_pkce_pair,
)
from app.main import app
from app.models.analytics import BrokerAppConfig, BrokerConnection
from app.models.trading import Holding
from app.models.user import User


def _register_trader(client: TestClient, username: str) -> tuple[int, dict[str, str]]:
    r = client.post(
        "/api/auth/register",
        json={
            "username": username,
            "email": f"{username}@example.com",
            "full_name": f"{username} Trader",
            "password": "TraderPass99!",
        },
    )
    assert r.status_code == 201, r.text
    data = r.json()
    return data["user"]["id"], {"Authorization": f"Bearer {data['access_token']}"}


def test_pkce_dhan_partner_and_groww_adapter_flows(db_session):
    # 1. Verify RFC 7636 PKCE pair generation & challenge embedded in Upstox OAuth URL
    verifier, challenge = generate_pkce_pair()
    assert len(verifier) >= 43 and len(challenge) >= 43
    upstox_res = build_official_oauth_start_url(
        "UPSTOX",
        {"api_key": "up-key-1"},
        "https://trade-pulse-green.vercel.app/api/brokers/callback/UPSTOX",
        state="st-123",
        code_challenge=challenge,
    )
    assert upstox_res["ok"] is True
    assert f"code_challenge={challenge}" in upstox_res["oauth_url"]
    assert "code_challenge_method=S256" in upstox_res["oauth_url"]

    # 2. Verify Dhan Partner Multi-User OAuth (partner_id + partner_secret, NO personal Dhan demat needed)
    def dhan_partner_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/partner/generate-consent":
            assert request.headers.get("partner_id") == "PARTNER-ID-01"
            assert request.headers.get("partner_secret") == "PARTNER-SEC-99"
            return httpx.Response(200, json={"consentId": "CONSENT-XYZ-123"})
        if request.url.path == "/partner/consume-consent":
            assert request.headers.get("partner_id") == "PARTNER-ID-01"
            return httpx.Response(
                200,
                json={
                    "dhanClientId": "1100998877",
                    "dhanClientName": "Ramesh Kumar",
                    "accessToken": "dhan-user-jwt-token",
                },
            )
        return httpx.Response(404)

    mock_http = httpx.Client(transport=httpx.MockTransport(dhan_partner_handler))
    p_start = build_official_oauth_start_url(
        "DHAN",
        {"partner_id": "PARTNER-ID-01", "partner_secret": "PARTNER-SEC-99"},
        "https://trade-pulse-green.vercel.app/api/brokers/callback/DHAN",
        state="dhan-st",
        http_client=mock_http,
    )
    assert p_start["ok"] is True
    assert p_start["flow"] == "DHAN_PARTNER_CONSENT"
    assert "consentId=CONSENT-XYZ-123" in p_start["oauth_url"]

    p_exch = exchange_official_oauth_callback(
        "DHAN",
        {"partner_id": "PARTNER-ID-01", "partner_secret": "PARTNER-SEC-99"},
        "https://trade-pulse-green.vercel.app/api/brokers/callback/DHAN",
        {"tokenId": "TOK-777"},
        http_client=mock_http,
    )
    assert p_exch["ok"] is True
    assert p_exch["client_id"] == "1100998877"
    assert p_exch["access_token"] == "dhan-user-jwt-token"

    # 3. Verify Groww Individual Trading Adapter (profile, funds, holdings, orders)
    def groww_handler(request: httpx.Request) -> httpx.Response:
        assert request.headers.get("X-API-VERSION") == "1.0"
        if request.url.path == "/v1/user/detail":
            return httpx.Response(200, json={"payload": {"name": "Suresh Reddy", "ucc": "GRW5544", "segments": ["CASH", "FNO"]}})
        if request.url.path == "/v1/margins/detail/user":
            return httpx.Response(200, json={"payload": {"clear_cash": 95000.0, "utilized_margin": 5000.0}})
        if request.url.path == "/v1/holdings/user":
            return httpx.Response(200, json={"payload": {"holdings": [{"trading_symbol": "TCS", "exchange": "NSE", "quantity": 5, "average_price": 3800.0, "ltp": 3900.0}]}})
        if request.url.path == "/v1/positions/user":
            return httpx.Response(200, json={"payload": {"positions": []}})
        if request.url.path == "/v1/order/list":
            return httpx.Response(200, json={"payload": {"orders": [{"groww_order_id": "G1", "order_status": "OPEN"}]}})
        return httpx.Response(404)

    groww = GrowwTradingAdapter({"access_token": "groww-bearer-1"}, http_client=httpx.Client(transport=httpx.MockTransport(groww_handler)))
    ver = groww.verify_session()
    assert ver["connected"] is True
    assert ver["profile"]["account_name"] == "Suresh Reddy"
    assert ver["funds"]["available_balance"] == 95000.0
    assert len(groww.get_holdings()) == 1


def test_multiuser_isolation_individual_setup_sync_and_csrf_expiry(db_session):
    client = TestClient(app)

    # Register two completely independent traders
    uid_a, hdr_a = _register_trader(client, "multi_trader_a")
    uid_b, hdr_b = _register_trader(client, "multi_trader_b")

    # Public consumer catalog uses friendly names & hides developer credential fields
    cat = client.get("/api/brokers/catalog", headers=hdr_a).json()["brokers"]
    names = {b["display_name"] for b in cat}
    assert {"Zerodha", "Angel One", "Dhan", "Upstox", "Fyers", "Groww"}.issubset(names)
    for b in cat:
        assert "individual_fields" not in b and "callback_url" not in b
    groww_card = next(b for b in cat if b["broker_name"] == "GROWW")
    assert groww_card["status"] == "COMING_SOON"

    # User A saves their OWN isolated Zerodha Individual Personal App -> receives OFFICIAL_OAUTH_REDIRECT
    res_ind = client.post(
        "/api/brokers/individual/connect",
        headers=hdr_a,
        json={
            "broker_name": "ZERODHA_KITE",
            "api_key": "usera_personal_key",
            "api_secret": "usera_personal_secret",
        },
    )
    assert res_ind.status_code == 200, res_ind.text
    assert res_ind.json()["next_step"] == "OFFICIAL_OAUTH_REDIRECT"
    conn_a_id = res_ind.json()["connection"]["id"]

    # User B MUST NEVER see or access User A's broker connection
    conns_b = client.get("/api/brokers/connections", headers=hdr_b).json()
    assert all(c["id"] != conn_a_id for c in conns_b)
    assert client.post(f"/api/brokers/{conn_a_id}/sync-account", headers=hdr_b).status_code == 404
    assert client.post(f"/api/brokers/{conn_a_id}/revoke", headers=hdr_b).status_code == 404

    # User A starts OAuth for their own isolated Individual Connection -> receives CSRF cookie & signed state
    start_a = client.post(f"/api/brokers/connections/{conn_a_id}/oauth/start", headers=hdr_a)
    assert start_a.status_code == 200
    assert "api_key=usera_personal_key" in start_a.json()["oauth_url"]
    cookie_a = start_a.cookies.get("tp_oauth_state")
    state_in_url = parse_qs(urlparse(start_a.json()["oauth_url"]).query)["redirect_params"][0].split("state=")[1]

    # 1. Invalid authorization error callback handled safely
    err_cb = complete_official_oauth_callback(
        broker_name="ZERODHA_KITE",
        params={"error": "access_denied", "error_description": "User cancelled login"},
        cookie_state=cookie_a,
        default_frontend_origin="http://localhost:5173",
        default_callback_url="http://localhost:8000/api/brokers/callback/ZERODHA_KITE",
        db=db_session,
    )
    assert err_cb["ok"] is False and "broker_error=" in err_cb["redirect_url"]

    # 2. CSRF nonce mismatch between URL state and cookie rejected cleanly
    forged_cookie = create_access_token("999", {"purpose": "broker_oauth_state", "broker_name": "ZERODHA_KITE", "nonce": "different"})
    csrf_cb = complete_official_oauth_callback(
        broker_name="ZERODHA_KITE",
        params={"request_token": "req-1", "state": state_in_url},
        cookie_state=forged_cookie,
        default_frontend_origin="http://localhost:5173",
        default_callback_url="http://localhost:8000/api/brokers/callback/ZERODHA_KITE",
        db=db_session,
    )
    assert csrf_cb["ok"] is False and "CSRF" in parse_qs(urlparse(csrf_cb["redirect_url"]).query)["broker_error"][0]

    # 3. Valid OAuth callback for User A completes & automatically syncs account profile, funds, holdings, orders
    def kite_user_a_mock(request: httpx.Request) -> httpx.Response:
        p = request.url.path
        if p.endswith("/session/token"):
            return httpx.Response(200, json={"data": {"access_token": "tok-user-a-live", "user_id": "ZA1001"}})
        if p.endswith("/user/margins"):
            return httpx.Response(200, json={"data": {"equity": {"net": 450000.0, "available": {"live_balance": 410000.0, "collateral": 40000.0}, "utilised": {"debits": 12500.0}}}})
        if p.endswith("/user/profile"):
            return httpx.Response(200, json={"data": {"user_name": "Trader A Real Name", "user_id": "ZA1001", "exchanges": ["NSE", "NFO"]}})
        if p.endswith("/portfolio/holdings"):
            return httpx.Response(200, json={"data": [{"tradingsymbol": "INFY", "exchange": "NSE", "quantity": 12, "average_price": 1600.0, "last_price": 1720.0}]})
        if p.endswith("/orders"):
            return httpx.Response(200, json={"data": [{"order_id": "ORD1", "status": "OPEN"}]})
        if p.endswith("/portfolio/positions"):
            return httpx.Response(200, json={"data": {"net": [{"tradingsymbol": "NIFTY26DEC25000CE", "quantity": 75}]}})
        if p.endswith("/trades"):
            return httpx.Response(200, json={"data": [{"trade_id": "TR1"}]})
        return httpx.Response(404)

    ok_cb = complete_official_oauth_callback(
        broker_name="ZERODHA_KITE",
        params={"request_token": "req-valid-a", "status": "success", "state": state_in_url},
        cookie_state=cookie_a,
        default_frontend_origin="http://localhost:5173",
        default_callback_url="http://localhost:8000/api/brokers/callback/ZERODHA_KITE",
        db=db_session,
        http_client=httpx.Client(transport=httpx.MockTransport(kite_user_a_mock)),
    )
    assert ok_cb["ok"] is True
    assert "broker_connected=ZERODHA_KITE" in ok_cb["redirect_url"]

    # Inspect User A's synchronized connection & isolated holdings
    conns_a = client.get("/api/brokers/connections", headers=hdr_a).json()
    zk_a = next(c for c in conns_a if c["id"] == conn_a_id)
    assert zk_a["account_name"] == "Trader A Real Name"
    assert zk_a["authorized_segments"] == ["NSE", "NFO"]
    assert zk_a["account_funds"]["available_balance"] == 410000.0
    assert zk_a["synced_snapshot"]["holdings_count"] == 1
    assert zk_a["synced_snapshot"]["open_positions_count"] == 1
    assert zk_a["synced_snapshot"]["pending_orders_count"] == 1
    assert zk_a["synced_snapshot"]["trades_count"] == 1

    # Confirmed live Holding created strictly for User A (NOT User B)
    assert db_session.query(Holding).filter(Holding.user_id == uid_a, Holding.is_simulated == False, Holding.trading_symbol == "INFY").count() == 1
    assert db_session.query(Holding).filter(Holding.user_id == uid_b, Holding.is_simulated == False).count() == 0

    # Paper vs Live isolation: switching to MANUAL_LIVE fails when ALLOW_LIVE_TRADING=False,
    # live submit is REJECTED, and User A's paper order is completely hidden from User B
    mode_try = client.post(
        "/api/trading/mode",
        headers=hdr_a,
        json={"trading_mode": "MANUAL_LIVE", "confirm_live_acknowledgment": True},
    )
    assert mode_try.status_code in (400, 403)

    from app.engines.order_engine import order_engine as oe
    live_try = oe.submit_order(
        db=db_session,
        user_id=uid_a,
        trading_symbol="RELIANCE",
        transaction_type="BUY",
        quantity=1,
        execution_mode="MANUAL_LIVE",
        ignore_session_window=True,
    )
    assert live_try.status == "REJECTED"

    # Paper order placed for User A is never visible to User B
    paper_ord = oe.submit_order(
        db=db_session,
        user_id=uid_a,
        trading_symbol="RELIANCE",
        transaction_type="BUY",
        quantity=1,
        execution_mode="PAPER",
        ignore_session_window=True,
    )
    assert paper_ord.status == "FULLY_FILLED"
    orders_b = client.get("/api/trading/orders", headers=hdr_b).json()
    assert all(o["id"] != paper_ord.id for o in orders_b)

    # PENDING_COMPLIANCE with valid daily token still counts as an active session in pre-live checklist
    from app.engines.risk_engine import risk_engine as re_check
    pre_chk = re_check.get_prelive_checklist(db_session, uid_a)
    chk_map = {c["key"]: c for c in pre_chk["checks"]}
    assert chk_map["broker_auth"]["passed"] is True
    assert chk_map["sebi_compliance"]["passed"] is False

    # Individual trader can unlock their own INDIVIDUAL connection with valid IPv4 + SEBI compliance (User B still blocked)
    assert client.post(
        f"/api/brokers/{conn_a_id}/compliance",
        headers=hdr_b,
        json={"static_ip_address": "203.0.113.10", "static_ip_verified": True, "algo_id": "99999", "sebi_compliance_verified": True},
    ).status_code == 404
    assert client.post(
        f"/api/brokers/{conn_a_id}/compliance",
        headers=hdr_a,
        json={"static_ip_address": "not-an-ip", "static_ip_verified": True, "algo_id": "99999", "sebi_compliance_verified": True},
    ).status_code == 400
    comp_ok = client.post(
        f"/api/brokers/{conn_a_id}/compliance",
        headers=hdr_a,
        json={"static_ip_address": "203.0.113.10", "static_ip_verified": True, "algo_id": "99999", "sebi_compliance_verified": True},
    )
    assert comp_ok.status_code == 200
    assert comp_ok.json()["status"] == "CONNECTED"
    assert comp_ok.json()["is_enabled"] is True

    # Expired session automatically reports RECONNECT_REQUIRED
    db_conn_a = db_session.query(BrokerConnection).filter(BrokerConnection.id == conn_a_id).first()
    db_conn_a.token_expires_at = now_ist() - timedelta(hours=1)
    db_session.commit()
    cat_after_exp = client.get("/api/brokers/catalog", headers=hdr_a).json()["brokers"]
    z_card = next(b for b in cat_after_exp if b["broker_name"] == "ZERODHA_KITE")
    assert z_card["status"] == "RECONNECT_REQUIRED"
    assert z_card["status_label"] == "Please Reconnect"

    # Disconnect / revoke clears credentials, snapshots, and synced live holdings cleanly
    rev = client.post(f"/api/brokers/{conn_a_id}/revoke", headers=hdr_a)
    assert rev.status_code == 200
    assert db_session.query(Holding).filter(Holding.user_id == uid_a, Holding.is_simulated == False).count() == 0
    db_session.refresh(db_conn_a)
    assert db_conn_a.encrypted_credentials == "" and db_conn_a.account_name == ""
