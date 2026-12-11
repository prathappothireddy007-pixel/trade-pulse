from datetime import date, datetime
from decimal import Decimal

from app.core.market_hours import IST, align_candle_window, get_market_status
from app.engines.candlestick import CandlestickEngine, aggregate_candles, to_heikin_ashi
from app.engines.market_data import market_data_engine
from app.models.market import Candle


def test_exchange_aligned_5m_windows():
    dt = datetime(2026, 4, 15, 9, 17, 42, tzinfo=IST)
    start, end = align_candle_window(dt, "5m")
    assert start.hour == 9 and start.minute == 15
    assert end.hour == 9 and end.minute == 20

    dt2 = datetime(2026, 4, 15, 15, 28, 0, tzinfo=IST)
    s2, e2 = align_candle_window(dt2, "5m")
    assert s2.hour == 15 and s2.minute == 25
    assert e2.hour == 15 and e2.minute == 30


def test_market_hours_holidays_and_weekends():
    # Republic Day Jan 26 2026
    hol = get_market_status(datetime(2026, 1, 26, 11, 0, tzinfo=IST))
    assert hol.is_holiday is True
    assert hol.is_open_for_trading is False

    # Regular trading hour on weekday (Wednesday Apr 15 2026)
    open_st = get_market_status(datetime(2026, 4, 15, 10, 30, tzinfo=IST))
    assert open_st.status == "OPEN"
    assert open_st.is_open_for_trading is True


def test_candle_dedup_and_out_of_order_guard():
    eng = CandlestickEngine()
    t1 = datetime(2026, 4, 15, 9, 16, 0, tzinfo=IST)
    t2 = datetime(2026, 4, 15, 9, 18, 0, tzinfo=IST)
    t3 = datetime(2026, 4, 15, 9, 21, 0, tzinfo=IST)
    t_old = datetime(2026, 4, 15, 9, 17, 0, tzinfo=IST)

    c, closed = eng.process_tick("NIFTY 50", Decimal("24000"), t1, 100, "5m")
    assert closed is None and c.volume == 100

    # Duplicate tick ignored
    c, closed = eng.process_tick("NIFTY 50", Decimal("24000"), t1, 100, "5m")
    assert c.volume == 100

    c, closed = eng.process_tick("NIFTY 50", Decimal("24020"), t2, 150, "5m")
    assert c.volume == 250 and c.high == Decimal("24020")

    # Cross into 09:20-09:25 closes 09:15-09:20 candle
    c, closed = eng.process_tick("NIFTY 50", Decimal("24030"), t3, 200, "5m")
    assert closed is not None
    assert closed["is_completed"] is True
    assert closed["open"] == 24000.0
    assert closed["close"] == 24020.0
    assert closed["volume"] == 250

    # Out-of-order tick from already closed window is safely ignored
    c_after, closed_after = eng.process_tick("NIFTY 50", Decimal("23500"), t_old, 999, "5m")
    assert closed_after is None
    assert c_after.low == Decimal("24030")


def test_heikin_ashi_and_aggregation():
    bars = [
        {"trading_symbol": "NIFTY 50", "interval": "5m", "start_time": "2026-04-15T09:15:00+05:30", "end_time": "2026-04-15T09:20:00+05:30", "time": 1, "open": 100, "high": 105, "low": 98, "close": 104, "volume": 1000, "is_completed": True},
        {"trading_symbol": "NIFTY 50", "interval": "5m", "start_time": "2026-04-15T09:20:00+05:30", "end_time": "2026-04-15T09:25:00+05:30", "time": 2, "open": 104, "high": 108, "low": 103, "close": 107, "volume": 1200, "is_completed": True},
        {"trading_symbol": "NIFTY 50", "interval": "5m", "start_time": "2026-04-15T09:25:00+05:30", "end_time": "2026-04-15T09:30:00+05:30", "time": 3, "open": 107, "high": 110, "low": 106, "close": 109, "volume": 800, "is_completed": True},
    ]
    agg = aggregate_candles(bars, "15m")
    assert len(agg) == 1
    assert agg[0]["open"] == 100.0
    assert agg[0]["high"] == 110.0
    assert agg[0]["low"] == 98.0
    assert agg[0]["close"] == 109.0
    assert agg[0]["volume"] == 3000

    ha = to_heikin_ashi(bars)
    assert len(ha) == 3
    assert ha[0]["close"] == round((100 + 105 + 98 + 104) / 4.0, 4)


def test_replay_freezes_when_closed_and_writes_during_open(db_session):
    before_count = db_session.query(Candle).count()

    # After 15:30 IST -> closed session: zero ticks, zero new candles, quotes frozen
    closed_dt = datetime(2026, 4, 15, 15, 32, 0, tzinfo=IST)
    updates_closed = market_data_engine.step_replay_ticks(db_session, now_override=closed_dt)
    assert updates_closed == []
    assert db_session.query(Candle).count() == before_count
    assert any(q.get("session_frozen") is True for q in market_data_engine.get_all_quotes())

    # Pre-open 09:05 IST -> ticks advance, but zero candles written
    pre_dt = datetime(2026, 4, 15, 9, 5, 0, tzinfo=IST)
    updates_pre = market_data_engine.step_replay_ticks(db_session, now_override=pre_dt)
    assert len(updates_pre) > 0
    assert all(closed_bar is None for _, closed_bar in updates_pre)
    assert db_session.query(Candle).count() == before_count

    # Open session 10:22 IST -> ticks advance & forming 5m candle aligned to 10:20-10:25
    open_dt = datetime(2026, 4, 15, 10, 22, 0, tzinfo=IST)
    updates_open = market_data_engine.step_replay_ticks(db_session, now_override=open_dt)
    assert len(updates_open) > 0
    from app.engines.candlestick import candlestick_engine
    forming = candlestick_engine.get_forming_candle("NIFTY 50", "5m")
    assert forming is not None
    assert "10:20:00" in forming["start_time"]
    assert "10:25:00" in forming["end_time"]

    # After 15:30 IST again -> no new candle created beyond 15:30
    after_close_dt = datetime(2026, 4, 15, 15, 35, 0, tzinfo=IST)
    updates_after = market_data_engine.step_replay_ticks(db_session, now_override=after_close_dt)
    assert updates_after == []
