from fastapi.testclient import TestClient

from app.engines.backtesting import backtest_to_csv, backtest_to_pdf_bytes, run_backtest
from app.engines.market_data import market_data_engine
from app.main import app


def test_backtest_reproducibility_and_exports(db_session):
    candles = market_data_engine.get_candles(db_session, "NIFTY 50", "5m", limit=200)
    conds = [
        {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 9}, "field": "value"}, "operator": "crosses_above", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 21}, "field": "value"}},
        {"group_type": "EXIT", "logic_operator": "OR", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 9}, "field": "value"}, "operator": "crosses_below", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 21}, "field": "value"}},
    ]
    r1 = run_backtest(candles, "EMA Cross", "BUY_CE", conds)
    r2 = run_backtest(candles, "EMA Cross", "BUY_CE", conds)
    assert r1["net_pnl"] == r2["net_pnl"]
    assert r1["total_trades"] == r2["total_trades"]
    assert "do NOT guarantee future returns" in r1["disclaimer"]

    csv_str = backtest_to_csv(r1)
    assert "Net PnL" in csv_str
    pdf_bytes = backtest_to_pdf_bytes(r1)
    assert pdf_bytes.startswith(b"%PDF")


def test_api_e2e_auth_charts_options_paper_trading_and_security():
    with TestClient(app) as client:
        # Unauthenticated protected endpoint denied
        unauth = client.get("/api/portfolio/summary")
        assert unauth.status_code == 401

        # Security headers check
        hz = client.get("/api/healthz")
        assert hz.status_code == 200
        assert hz.headers.get("X-Content-Type-Options") == "nosniff"
        assert hz.headers.get("X-Frame-Options") == "DENY"

        # Demo login
        login = client.post("/api/auth/demo-login")
        assert login.status_code == 200
        token = login.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # 5m Candles & Indicators
        c_res = client.get("/api/market/candles?symbol=NIFTY%2050&interval=5m")
        assert c_res.status_code == 200
        assert len(c_res.json()["candles"]) >= 50

        # Options Chain
        oc = client.get("/api/options/chain?underlying=NIFTY%2050&strikes=5")
        assert oc.status_code == 200
        assert len(oc.json()["rows"]) > 0

        # Paper order -> portfolio -> analytics -> journal
        ord_res = client.post(
            "/api/trading/orders",
            headers=headers,
            json={"trading_symbol": "NIFTY 50", "transaction_type": "BUY", "quantity": 75, "order_type": "MARKET", "reason": "E2E API Test"},
        )
        assert ord_res.status_code == 200
        assert ord_res.json()["is_simulated"] is True

        # Live mode activation blocked without verified broker
        live_try = client.post("/api/trading/mode", headers=headers, json={"trading_mode": "LIVE", "confirm_live_acknowledgment": True})
        assert live_try.status_code == 403

        # Analytics & Backtest endpoints
        an = client.get("/api/portfolio/analytics", headers=headers)
        assert an.status_code == 200
        assert an.json()["is_simulated"] is True

        # Broker secret masking check
        save_b = client.post(
            "/api/brokers/connect",
            headers=headers,
            json={"broker_name": "ZERODHA_KITE", "client_id": "ZZ9988", "credentials": {"api_key": "SECRET12345"}, "sebi_compliance_verified": False},
        )
        assert save_b.status_code == 200
        assert save_b.json()["is_enabled"] is False
        conns = client.get("/api/brokers/connections", headers=headers).json()
        assert "SECRET12345" not in str(conns)
