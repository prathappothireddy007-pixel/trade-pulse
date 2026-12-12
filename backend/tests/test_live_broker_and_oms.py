from datetime import datetime, timedelta
from decimal import Decimal
import json

import httpx
from fastapi.testclient import TestClient

from app.core.market_hours import IST, now_ist
from app.core.security import SecretVault
from app.engines.broker_adapter import DhanHQAdapter, ZerodhaKiteAdapter
from app.engines.market_data import market_data_engine
from app.engines.order_engine import order_engine
from app.engines.risk_engine import risk_engine
from app.main import app
from app.models.analytics import BrokerConnection
from app.models.trading import Order, Position
from app.models.user import User


def _make_dhan_mock_client(mode: str = "filled", with_position: bool = False) -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if request.method == "GET" and path.endswith("/fundlimit"):
            return httpx.Response(
                200,
                json={"availabelBalance": 250000.0, "utilizedAmount": 12000.0, "collateralAmount": 50000.0, "sodLimit": 262000.0},
            )
        if request.method == "POST" and path.endswith("/margincalculator"):
            return httpx.Response(200, json={"totalMargin": 8500.0, "availabelBalance": 250000.0, "insufficientBalance": False})
        if request.method == "POST" and path.endswith("/orders"):
            if mode == "timeout":
                raise httpx.ReadTimeout("Simulated broker gateway timeout", request=request)
            if mode == "reject":
                return httpx.Response(400, json={"errorMessage": "Insufficient margin at exchange"})
            if mode == "partial":
                return httpx.Response(
                    200,
                    json={"orderId": "DHAN-PART-1", "exchangeOrderId": "EX-9001", "orderStatus": "PART_TRADED", "filledQty": 75, "averageTradedPrice": 120.5},
                )
            if mode == "pending":
                return httpx.Response(
                    200,
                    json={"orderId": "DHAN-PEND-1", "orderStatus": "PENDING", "filledQty": 0, "averageTradedPrice": 0},
                )
            return httpx.Response(
                200,
                json={"orderId": "DHAN-FILL-1", "exchangeOrderId": "EX-9002", "orderStatus": "TRADED", "filledQty": 75, "averageTradedPrice": 121.0},
            )
        if request.method == "PUT" and "/orders/" in path:
            return httpx.Response(200, json={"orderStatus": "PENDING"})
        if request.method == "DELETE" and "/orders/" in path:
            return httpx.Response(200, json={"orderStatus": "CANCELLED"})
        if request.method == "GET" and "/orders/" in path:
            return httpx.Response(
                200,
                json={"orderId": "DHAN-REC-1", "exchangeOrderId": "EX-RECON", "orderStatus": "TRADED", "quantity": 1, "filledQty": 1, "averageTradedPrice": 122.0},
            )
        if request.method == "GET" and path.endswith("/positions"):
            return httpx.Response(200, json=[{"tradingSymbol": "RELIANCE", "netQty": 1}] if with_position else [])
        return httpx.Response(404, json={"errorMessage": "Not mocked"})

    return httpx.Client(transport=httpx.MockTransport(handler))


def test_dhan_and_zerodha_adapters_via_mock_transport():
    dhan = DhanHQAdapter({"client_id": "110001", "access_token": "jwt-tok"}, sandbox_mode=True, http_client=_make_dhan_mock_client("filled"))
    assert dhan.base_url == "https://sandbox.dhan.co/v2"
    ver = dhan.verify_session()
    assert ver["connected"] is True
    assert ver["funds"]["available_balance"] == 250000.0
    m = dhan.calculate_margin({"trading_symbol": "NIFTY50CE", "exchange": "NFO", "transaction_type": "BUY", "quantity": 75, "price": 120})
    assert m["required_margin"] == 8500.0

    # Zerodha Kite OAuth + order placement
    def kite_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/session/token"):
            return httpx.Response(200, json={"data": {"access_token": "kite-daily-tok", "user_id": "ZK1234"}})
        if request.url.path.endswith("/user/margins"):
            return httpx.Response(200, json={"data": {"equity": {"net": 180000.0, "available": {"live_balance": 175000.0, "collateral": 5000.0}, "utilised": {"debits": 10000.0}}}})
        if request.url.path.endswith("/orders/regular") and request.method == "POST":
            return httpx.Response(200, json={"data": {"order_id": "KITE-7788"}})
        return httpx.Response(404)

    kite = ZerodhaKiteAdapter({"api_key": "kkey", "api_secret": "ksec"}, http_client=httpx.Client(transport=httpx.MockTransport(kite_handler)))
    assert "api_key=kkey" in kite.build_oauth_login_url("kkey")
    exch = kite.exchange_request_token("req-123")
    assert exch["ok"] is True and exch["access_token"] == "kite-daily-tok"
    kver = kite.verify_session()
    assert kver["connected"] is True and kver["funds"]["available_balance"] == 175000.0
    kord = kite.place_order({"client_order_id": "TP-1", "trading_symbol": "RELIANCE", "exchange": "NSE", "transaction_type": "BUY", "quantity": 1, "algo_id": "99999"})
    assert kord["status"] == "SUBMITTED" and kord["broker_order_id"] == "KITE-7788"


def test_live_oms_timeout_unknown_reconcile_modify_cancel_and_partial_exit(db_session):
    vault = SecretVault()
    user = db_session.query(User).filter(User.username == "trader").first()
    if not user:
        user = User(username="live_tester", email="livetester@example.com", password_hash="x", full_name="Live Tester")
        db_session.add(user)
        db_session.commit()
        db_session.refresh(user)

    # Ensure fresh open quotes
    market_data_engine.load_initial_quotes_from_db(db_session)
    market_data_engine.step_replay_ticks(db_session, now_override=datetime(2026, 12, 11, 10, 20, tzinfo=IST))

    # Partial exit in Paper mode first
    p_order = order_engine.submit_order(
        db=db_session,
        user_id=user.id,
        trading_symbol="RELIANCE",
        transaction_type="BUY",
        quantity=10,
        execution_mode="PAPER",
        order_type="MARKET",
        intent="OPEN_LONG",
        ignore_session_window=True,
    )
    assert p_order.status == "FULLY_FILLED"
    pos = db_session.query(Position).filter(Position.user_id == user.id, Position.trading_symbol == "RELIANCE", Position.status == "OPEN").first()
    assert pos is not None and pos.quantity == 10

    part_exit = order_engine.submit_order(
        db=db_session,
        user_id=user.id,
        trading_symbol="RELIANCE",
        transaction_type="SELL",
        quantity=4,
        execution_mode="PAPER",
        order_type="MARKET",
        intent="CLOSE_LONG",
        reason="Partial exit check",
        ignore_session_window=True,
    )
    assert part_exit.status == "FULLY_FILLED"
    db_session.refresh(pos)
    assert pos.status == "OPEN" and pos.quantity == 6

    # Verify Pre-Live Checklist blocks live by default when ALLOW_LIVE_TRADING=False
    checklist = risk_engine.get_prelive_checklist(db_session, user.id)
    assert checklist["eligible_manual_live"] is False
    assert checklist["eligible_auto_live"] is False

    # Setup verified Dhan sandbox connection & temporarily toggle ALLOW_LIVE_TRADING in risk_engine/trading settings for unit test with MockTransport
    conn = BrokerConnection(
        user_id=user.id,
        broker_name="DHAN",
        display_name="DhanHQ API v2",
        client_id="110001",
        encrypted_credentials=vault.encrypt_json({"client_id": "110001", "access_token": "tok"}),
        status="CONNECTED",
        is_enabled=True,
        sebi_compliance_verified=True,
        static_ip_verified=True,
        static_ip_address="203.0.113.10",
        algo_id="99999",
        sandbox_mode=True,
        token_expires_at=now_ist() + timedelta(hours=12),
        permissions_json={"market_data": True, "manual_orders": True, "auto_orders": True, "derivatives": True, "options_buying": True, "options_selling": False},
        account_funds_json={"available_balance": 250000.0, "available_margin": 250000.0, "used_margin": 0.0, "equity": 250000.0, "synced_at": now_ist().isoformat()},
    )
    db_session.add(conn)
    cfg = risk_engine.get_or_create_config(db_session, user.id)
    prev_live_cfg = cfg.is_configured_for_live
    cfg.is_configured_for_live = True
    cfg.live_reconciliation_ok = True
    db_session.commit()

    from app.engines import risk_engine as re_mod
    prev_allow = re_mod.settings.ALLOW_LIVE_TRADING
    re_mod.settings.ALLOW_LIVE_TRADING = True
    try:
        # Automated strategy order MUST be blocked in MANUAL_LIVE
        blocked_auto = order_engine.submit_order(
            db=db_session,
            user_id=user.id,
            trading_symbol="RELIANCE",
            transaction_type="BUY",
            quantity=1,
            execution_mode="MANUAL_LIVE",
            is_automated=True,
            ignore_session_window=True,
            broker_client=_make_dhan_mock_client("filled"),
        )
        assert blocked_auto.status == "REJECTED"
        assert "Manual Live" in (blocked_auto.rejection_reason or "")

        # Timeout marks UNKNOWN & blocks next entry until reconciled
        unk = order_engine.submit_order(
            db=db_session,
            user_id=user.id,
            trading_symbol="RELIANCE",
            transaction_type="BUY",
            quantity=1,
            execution_mode="MANUAL_LIVE",
            is_automated=False,
            ignore_session_window=True,
            broker_client=_make_dhan_mock_client("timeout"),
        )
        assert unk.status == "UNKNOWN"
        db_session.refresh(cfg)
        assert cfg.live_reconciliation_ok is False

        blocked_while_unknown = order_engine.submit_order(
            db=db_session,
            user_id=user.id,
            trading_symbol="RELIANCE",
            transaction_type="BUY",
            quantity=1,
            execution_mode="MANUAL_LIVE",
            is_automated=False,
            ignore_session_window=True,
            broker_client=_make_dhan_mock_client("filled"),
        )
        assert blocked_while_unknown.status == "REJECTED"
        assert "reconciled" in (blocked_while_unknown.rejection_reason or "").lower()

        # Reconcile resolves UNKNOWN order and verifies discrepancy check
        rec_mismatch = order_engine.reconcile_live_orders(db_session, user.id, conn, broker_client=_make_dhan_mock_client("filled", with_position=False))
        assert rec_mismatch["live_reconciliation_ok"] is False
        assert len(rec_mismatch["discrepancies"]) == 1
        db_session.refresh(unk)
        assert unk.status == "FULLY_FILLED"

        rec = order_engine.reconcile_live_orders(db_session, user.id, conn, broker_client=_make_dhan_mock_client("filled", with_position=True))
        assert rec["live_reconciliation_ok"] is True

        # Pending live order -> modify -> cancel
        pend = order_engine.submit_order(
            db=db_session,
            user_id=user.id,
            trading_symbol="RELIANCE",
            transaction_type="BUY",
            quantity=1,
            execution_mode="MANUAL_LIVE",
            order_type="LIMIT",
            price=1200.0,
            is_automated=False,
            ignore_session_window=True,
            broker_client=_make_dhan_mock_client("pending"),
        )
        assert pend.status == "PENDING"
        mod = order_engine.modify_order(db_session, user.id, pend.id, price=1210.0, broker_client=_make_dhan_mock_client("pending"))
        assert float(mod.price) == 1210.0
        can = order_engine.cancel_order_by_id(db_session, user.id, pend.id, broker_client=_make_dhan_mock_client("pending"))
        assert can.status == "CANCELLED"
    finally:
        re_mod.settings.ALLOW_LIVE_TRADING = prev_allow
        cfg.is_configured_for_live = prev_live_cfg
        cfg.live_reconciliation_ok = True
        db_session.commit()


def test_static_ip_exclusivity_blocks_dynamic_vercel_and_routes_proxy(db_session, monkeypatch):
    from app.core.security import hash_password
    from app.engines.broker_adapter import create_broker_http_client
    from app.engines import risk_engine as re_mod

    user = db_session.query(User).filter(User.username == "paper_oms_tester").first()
    if not user:
        user = User(
            username="static_ip_tester",
            email="static_ip_tester@example.com",
            full_name="Static IP Tester",
            password_hash=hash_password("Pass1234!"),
            role="TRADER",
        )
        db_session.add(user)
        db_session.flush()
    cfg = risk_engine.get_or_create_config(db_session, user.id)
    prev_live = cfg.is_configured_for_live
    cfg.is_configured_for_live = True
    cfg.live_reconciliation_ok = True

    conn = db_session.query(BrokerConnection).filter(BrokerConnection.user_id == user.id, BrokerConnection.broker_name != "SIMULATED").first()
    if not conn:
        conn = BrokerConnection(
            user_id=user.id,
            broker_name="UPSTOX",
            display_name="Upstox",
            client_id="UP1001",
            encrypted_credentials=SecretVault().encrypt_json({"api_key": "k", "api_secret": "s", "access_token": "t"}),
            status="CONNECTED",
            is_enabled=True,
            sebi_compliance_verified=True,
            static_ip_verified=True,
            static_ip_address="203.0.113.10",
            algo_id="99999",
            token_expires_at=now_ist() + timedelta(hours=12),
            permissions_json={"market_data": True, "manual_orders": True, "auto_orders": True, "derivatives": True, "options_buying": True, "options_selling": False},
            account_funds_json={"available_balance": 250000.0, "available_margin": 250000.0, "used_margin": 0.0, "equity": 250000.0, "synced_at": now_ist().isoformat()},
        )
        db_session.add(conn)
    db_session.commit()

    prev_allow = re_mod.settings.ALLOW_LIVE_TRADING
    prev_proxy = re_mod.settings.BROKER_OUTBOUND_PROXY_URL
    prev_expected = re_mod.settings.EXPECTED_STATIC_OUTBOUND_IP
    try:
        re_mod.settings.ALLOW_LIVE_TRADING = True
        re_mod.settings.BROKER_OUTBOUND_PROXY_URL = ""
        re_mod.settings.EXPECTED_STATIC_OUTBOUND_IP = ""

        # Dynamic Vercel serverless host WITHOUT static proxy MUST reject live order
        monkeypatch.setenv("VERCEL", "1")
        chk = risk_engine.get_prelive_checklist(db_session, user.id)
        chk_map = {c["key"]: c for c in chk["checks"]}
        assert chk_map["sebi_compliance"]["passed"] is False
        assert "Dynamic serverless" in chk_map["sebi_compliance"]["detail"]

        blocked_dyn = order_engine.submit_order(
            db=db_session,
            user_id=user.id,
            trading_symbol="RELIANCE",
            transaction_type="BUY",
            quantity=1,
            execution_mode="MANUAL_LIVE",
            ignore_session_window=True,
        )
        assert blocked_dyn.status == "REJECTED"
        assert "Dynamic serverless" in (blocked_dyn.rejection_reason or "")

        # Persistent VPS host with mismatched registered IP MUST reject live order
        monkeypatch.delenv("VERCEL", raising=False)
        re_mod.settings.EXPECTED_STATIC_OUTBOUND_IP = "198.51.100.77"
        blocked_ip = order_engine.submit_order(
            db=db_session,
            user_id=user.id,
            trading_symbol="RELIANCE",
            transaction_type="BUY",
            quantity=1,
            execution_mode="MANUAL_LIVE",
            ignore_session_window=True,
        )
        assert blocked_ip.status == "REJECTED"
        assert "does not match configured static egress IP" in (blocked_ip.rejection_reason or "")

        # Verify create_broker_http_client attaches BROKER_OUTBOUND_PROXY_URL when configured
        re_mod.settings.BROKER_OUTBOUND_PROXY_URL = "http://198.51.100.77:3128"
        proxied_client = create_broker_http_client(timeout_seconds=5.0)
        try:
            assert len(proxied_client._mounts) > 0
        finally:
            proxied_client.close()
    finally:
        re_mod.settings.ALLOW_LIVE_TRADING = prev_allow
        re_mod.settings.BROKER_OUTBOUND_PROXY_URL = prev_proxy
        re_mod.settings.EXPECTED_STATIC_OUTBOUND_IP = prev_expected
        cfg.is_configured_for_live = prev_live
        db_session.commit()
