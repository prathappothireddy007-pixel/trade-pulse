from fastapi.testclient import TestClient
import hashlib
import jwt

from app.core.secrets_check import validate_secrets
from app.engines.backtesting import backtest_to_csv, backtest_to_pdf_bytes, run_backtest
from app.engines.market_data import market_data_engine
from app.main import app
from app.models.user import PasswordResetToken, User


def test_secrets_validation_blocks_dev_and_short_keys():
    errs = validate_secrets("dev-tradepulse-change-in-production-9f8e7d6c5b4a", "short")
    assert any("JWT_SECRET_KEY" in e and "dev-" in e for e in errs)
    assert any("ENCRYPTION_KEY" in e and "48" in e for e in errs)
    assert validate_secrets("a" * 64, "b" * 48) == []


def test_backtest_reproducibility_honesty_and_exports(db_session):
    candles = market_data_engine.get_candles(db_session, "NIFTY 50", "5m", limit=200)
    conds = [
        {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 9}, "field": "value"}, "operator": "crosses_above", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 21}, "field": "value"}},
        {"group_type": "EXIT", "logic_operator": "OR", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 9}, "field": "value"}, "operator": "crosses_below", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 21}, "field": "value"}},
    ]
    r1 = run_backtest(candles, "EMA Cross", "BUY_CE", conds)
    r2 = run_backtest(candles, "EMA Cross", "BUY_CE", conds)
    assert r1["net_pnl"] == r2["net_pnl"]
    assert r1["total_trades"] == r2["total_trades"]
    assert r1["data_days"] >= 1
    assert r1["data_bars"] == len(candles)
    assert r1["sample_warning"] is not None
    if r1["gross_loss"] == 0:
        assert r1["profit_factor"] is None

    csv_str = backtest_to_csv(r1)
    assert "Net PnL" in csv_str
    pdf_bytes = backtest_to_pdf_bytes(r1)
    assert pdf_bytes.startswith(b"%PDF")


def test_api_e2e_security_demo_isolation_passwords_preview_and_cron(db_session):
    with TestClient(app) as client:
        # 1. Forged JWT signed with old dev key gets 401
        forged_token = jwt.encode(
            {"sub": "1", "username": "trader"},
            "dev-tradepulse-change-in-production-9f8e7d6c5b4a",
            algorithm="HS256",
        )
        forged_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {forged_token}"})
        assert forged_res.status_code == 401

        # 2. Isolated Demo users per call
        d1 = client.post("/api/auth/demo-login")
        d2 = client.post("/api/auth/demo-login")
        assert d1.status_code == 200 and d2.status_code == 200
        assert d1.json()["user"]["username"] != d2.json()["user"]["username"]
        assert d1.json()["user"]["username"].startswith("demo_")
        assert d1.json()["user"]["is_demo"] is True

        h1 = {"Authorization": f"Bearer {d1.json()['access_token']}"}
        h2 = {"Authorization": f"Bearer {d2.json()['access_token']}"}

        # 3. Order preview blocks excessive notional and allows affordable option order
        prev_bad = client.get(
            "/api/trading/order-preview?trading_symbol=NIFTY%2050&transaction_type=BUY&quantity=75",
            headers=h1,
        )
        assert prev_bad.status_code == 200
        assert prev_bad.json()["within_limits"] is False
        assert len(prev_bad.json()["blockers"]) > 0

        # Affordable RELIANCE order preview & execution
        prev_ok = client.get(
            "/api/trading/order-preview?trading_symbol=RELIANCE&transaction_type=BUY&quantity=5",
            headers=h1,
        )
        assert prev_ok.status_code == 200
        assert prev_ok.json()["within_limits"] is True

        ord_res = client.post(
            "/api/trading/orders",
            headers=h1,
            json={"trading_symbol": "RELIANCE", "transaction_type": "BUY", "quantity": 5, "order_type": "MARKET", "reason": "E2E Test"},
        )
        assert ord_res.status_code == 200 and ord_res.json()["status"] == "FULLY_FILLED"

        # Demo user 2 does NOT see demo user 1's order
        u2_orders = client.get("/api/trading/orders", headers=h2).json()
        assert len(u2_orders) == 0

        # Position SL/Target validation (Task 10 #6)
        pos_id = client.get("/api/portfolio/summary", headers=h1).json()["open_positions"][0]["id"]
        bad_sl = client.patch(f"/api/trading/positions/{pos_id}", headers=h1, json={"stop_loss": 999999})
        assert bad_sl.status_code == 400
        bad_tgt = client.patch(f"/api/trading/positions/{pos_id}", headers=h1, json={"target_price": 1.0})
        assert bad_tgt.status_code == 400

        # 4. Cron endpoint protected by CRON_SECRET
        cron_unauth = client.get("/api/cron/tick")
        assert cron_unauth.status_code == 401
        cron_ok = client.get("/api/cron/tick", headers={"Authorization": "Bearer test-cron-secret-123456"})
        assert cron_ok.status_code == 200 and cron_ok.json()["ok"] is True
        wk = client.get("/api/trading/worker/status").json()
        assert wk["last_cron_ist"] is not None

        # 5. Register, change password invalidates old token, forgot/reset single-use token
        reg = client.post(
            "/api/auth/register",
            json={"username": "alice_trader", "email": "alice@example.com", "full_name": "Alice", "password": "Password123"},
        )
        assert reg.status_code == 201
        old_tok = reg.json()["access_token"]
        chg = client.post(
            "/api/auth/change-password",
            headers={"Authorization": f"Bearer {old_tok}"},
            json={"current_password": "Password123", "new_password": "NewPassword456"},
        )
        assert chg.status_code == 200
        # Old token must now be rejected
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {old_tok}"}).status_code == 401

        # Forgot & Reset password single-use check
        client.post("/api/auth/forgot-password", json={"email": "alice@example.com"})
        alice_row = db_session.query(User).filter(User.username == "alice_trader").first()
        # Insert deterministic reset token directly to test single-use endpoint
        import secrets
        raw_reset = secrets.token_urlsafe(32)
        from app.core.market_hours import now_ist
        from datetime import timedelta
        db_session.add(PasswordResetToken(
            user_id=alice_row.id,
            token_hash=hashlib.sha256(raw_reset.encode("utf-8")).hexdigest(),
            expires_at=now_ist() + timedelta(minutes=30),
            used=False,
        ))
        db_session.commit()

        r_ok = client.post("/api/auth/reset-password", json={"token": raw_reset, "new_password": "ResetPassword789"})
        assert r_ok.status_code == 200
        # Re-use fails
        r_again = client.post("/api/auth/reset-password", json={"token": raw_reset, "new_password": "AnotherPassword1"})
        assert r_again.status_code == 400

        # 6. Rate limiting on login (11th rapid login attempt returns 429)
        statuses = []
        for _ in range(11):
            res_l = client.post("/api/auth/login", json={"username": "alice_trader", "password": "ResetPassword789"})
            statuses.append(res_l.status_code)
        assert 429 in statuses

        # 7. Capacitor mobile origins allowed via CORS
        for cap_origin in ("https://localhost", "capacitor://localhost"):
            preflight = client.options(
                "/api/market/quotes",
                headers={"Origin": cap_origin, "Access-Control-Request-Method": "GET"},
            )
            assert preflight.headers.get("access-control-allow-origin") == cap_origin


def test_replay_persists_live_quote_snapshot_to_db(db_session):
    from datetime import datetime
    from app.core.market_hours import IST
    from app.engines.candlestick import candlestick_engine
    from app.models.market import MarketTick

    saved_forming = dict(candlestick_engine._forming)
    try:
        market_data_engine.load_initial_quotes_from_db(db_session)
        open_dt = datetime(2026, 12, 11, 10, 15, tzinfo=IST)
        updates = market_data_engine.step_replay_ticks(db_session, now_override=open_dt)
        assert len(updates) > 0
        mem_ltp = market_data_engine.get_quote("NIFTY 50")["ltp"]
        db_row = (
            db_session.query(MarketTick)
            .filter(MarketTick.trading_symbol == "NIFTY 50")
            .order_by(MarketTick.id.desc())
            .first()
        )
        assert db_row is not None
        assert round(float(db_row.ltp), 2) == round(mem_ltp, 2)
    finally:
        candlestick_engine._forming.clear()
        candlestick_engine._forming.update(saved_forming)
