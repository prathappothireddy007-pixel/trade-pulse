import asyncio
from datetime import datetime, timedelta
import httpx
from fastapi.testclient import TestClient

from app.core.market_hours import IST
from app.engines.live_feed import collect_live_market_data
from app.engines.market_data import market_data_engine
from app.main import app
from app.models.market import Candle, Instrument, MarketTick
from app.seed import EXPANDED_BASE_DEFS, ensure_expanded_instruments


def test_expanded_instruments_and_watchlists(db_session):
    ensure_expanded_instruments(db_session)
    db_session.commit()

    all_base = db_session.query(Instrument).filter(Instrument.instrument_type.in_(["INDEX", "EQ"])).all()
    assert len(all_base) >= len(EXPANDED_BASE_DEFS)
    syms = {i.trading_symbol for i in all_base}
    for expected in ("NIFTY 50", "BANKNIFTY", "SENSEX", "RELIANCE", "HDFCBANK", "HAL", "BEL", "ZOMATO", "MARUTI", "BAJFINANCE"):
        assert expected in syms

    with TestClient(app) as client:
        d = client.post("/api/auth/demo-login")
        assert d.status_code == 200
        h = {"Authorization": f"Bearer {d.json()['access_token']}"}

        wls = client.get("/api/market/watchlists", headers=h).json()
        assert len(wls[0]["items"]) >= 10

        created = client.post("/api/market/watchlists/create", headers=h, json={"name": "Defence & IT"})
        assert created.status_code == 200
        wl_id = created.json()["id"]

        bulk = client.post(
            "/api/market/watchlists/bulk-add",
            headers=h,
            json={"watchlist_id": wl_id, "symbols": ["HAL", "BEL", "TCS", "INFY"]},
        )
        assert bulk.status_code == 200 and bulk.json()["added"] == 4

        wls2 = client.get("/api/market/watchlists", headers=h).json()
        target = next(w for w in wls2 if w["id"] == wl_id)
        assert len(target["items"]) == 4

        del_res = client.delete(f"/api/market/watchlists/{wl_id}", headers=h)
        assert del_res.status_code == 200


def test_live_feed_collector_with_mock_yahoo(db_session):
    ts_base = int(datetime(2026, 12, 11, 15, 0, tzinfo=IST).timestamp())

    def handler(request: httpx.Request) -> httpx.Response:
        if "%5ENSEI" in str(request.url) or "^NSEI" in str(request.url):
            return httpx.Response(
                200,
                json={
                    "chart": {
                        "result": [
                            {
                                "meta": {
                                    "regularMarketPrice": 25921.8,
                                    "chartPreviousClose": 25880.0,
                                    "regularMarketDayHigh": 25950.0,
                                    "regularMarketDayLow": 25820.0,
                                    "regularMarketOpen": 25860.0,
                                    "regularMarketVolume": 1234567,
                                    "regularMarketTime": ts_base + 1500,
                                },
                                "timestamp": [ts_base, ts_base + 300, ts_base + 600],
                                "indicators": {
                                    "quote": [
                                        {
                                            "open": [25900.0, 25910.0, 25915.0],
                                            "high": [25920.0, 25925.0, 25930.0],
                                            "low": [25895.0, 25905.0, 25912.0],
                                            "close": [25910.0, 25915.0, 25921.8],
                                            "volume": [10000, 12000, 15000],
                                        }
                                    ]
                                },
                            }
                        ]
                    }
                },
            )
        return httpx.Response(404)

    async def _run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as mock_client:
            return await collect_live_market_data(db_session, symbols=["NIFTY 50"], http_client=mock_client)

    prev_provider = market_data_engine._provider_name
    try:
        res = asyncio.run(_run())
        assert res["synced_count"] == 1
        assert res["provider"] == "YAHOO_FINANCE"
        assert "NIFTY 50" in res["symbols"]
        q = market_data_engine.get_quote("NIFTY 50")
        assert q is not None and q["ltp"] == 25921.8 and q["provider"] == "YAHOO_FINANCE" and q["is_simulated"] is False

        tick = db_session.query(MarketTick).filter(MarketTick.trading_symbol == "NIFTY 50").order_by(MarketTick.id.desc()).first()
        assert tick is not None and round(float(tick.ltp), 2) == 25921.8 and tick.is_simulated is False
    finally:
        market_data_engine._provider_name = prev_provider
