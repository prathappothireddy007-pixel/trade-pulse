from datetime import date, timedelta
from decimal import Decimal
import uuid

from app.engines.market_data import market_data_engine
from app.engines.order_engine import order_engine
from app.engines.risk_engine import risk_engine
from app.models.market import Instrument
from app.models.trading import Position
from app.models.user import User


def test_risk_blocks_uncovered_short_expired_stale_and_live(db_session):
    user = db_session.query(User).filter(User.username == "trader").first()
    opt = db_session.query(Instrument).filter(Instrument.instrument_type == "CE", Instrument.is_active == True).first()

    # 1. Block uncovered short option by default
    d1 = risk_engine.evaluate_order_risk(
        db_session, user.id, opt.trading_symbol, "SELL", "OPEN_SHORT", opt.lot_size, Decimal("150"), "PAPER", is_automated=True, ignore_session_window=True
    )
    assert not d1.allowed and "uncovered short" in d1.reason.lower()

    # 2. Block LIVE trading when unverified / disabled
    d_live = risk_engine.evaluate_order_risk(
        db_session, user.id, opt.trading_symbol, "BUY", "OPEN_LONG", opt.lot_size, Decimal("150"), "LIVE", is_automated=False
    )
    assert not d_live.allowed

    # 3. Block stale/interrupted market data
    market_data_engine.set_interruption(True)
    d_stale = risk_engine.evaluate_order_risk(
        db_session, user.id, opt.trading_symbol, "BUY", "OPEN_LONG", opt.lot_size, Decimal("150"), "PAPER", is_automated=True, ignore_session_window=True
    )
    assert not d_stale.allowed and "stale" in d_stale.reason.lower()
    market_data_engine.set_interruption(False)

    # 4. Block expired contract
    exp_sym = f"EXPIRED_TEST_{uuid.uuid4().hex[:6]}"
    db_session.add(Instrument(
        symbol="NIFTY 50",
        trading_symbol=exp_sym,
        name="Expired Option",
        exchange="NFO",
        segment="OPTIDX",
        underlying_symbol="NIFTY 50",
        instrument_type="CE",
        expiry_date=date.today() - timedelta(days=2),
        strike_price=Decimal("24000"),
        lot_size=75,
    ))
    db_session.commit()
    d_exp = risk_engine.evaluate_order_risk(
        db_session, user.id, exp_sym, "BUY", "OPEN_LONG", 75, Decimal("100"), "PAPER"
    )
    assert not d_exp.allowed and "expired" in d_exp.reason.lower()


def test_paper_order_lifecycle_idempotency_and_sl_exit(db_session):
    from app.engines.options_engine import select_smart_option_contract
    user = db_session.query(User).filter(User.username == "trader").first()
    sel = select_smart_option_contract(db_session, "NIFTY 50", "CE", moneyness_pref="ATM")["selected"]
    assert sel is not None
    opt_sym = sel["trading_symbol"]
    opt_lot = sel["lot_size"]

    cid = f"IDEM-{uuid.uuid4().hex[:8]}"
    o1 = order_engine.submit_order(
        db_session, user.id, opt_sym, "BUY", opt_lot, "PAPER", "MARKET", intent="OPEN_LONG", client_order_id=cid, reason="Unit test open"
    )
    assert o1.status == "FULLY_FILLED", o1.rejection_reason
    assert o1.is_simulated is True

    # Idempotent retry returns exact same order without double fill
    o2 = order_engine.submit_order(
        db_session, user.id, opt_sym, "BUY", opt_lot, "PAPER", "MARKET", intent="OPEN_LONG", client_order_id=cid, reason="Duplicate retry"
    )
    assert o1.id == o2.id

    pos = db_session.query(Position).filter(Position.user_id == user.id, Position.trading_symbol == opt_sym, Position.status == "OPEN").first()
    assert pos is not None

    # Pause new automated entries -> protective SL monitor must STILL exit position when SL triggers!
    cfg = risk_engine.get_or_create_config(db_session, user.id)
    cfg.automation_paused = True
    pos.stop_loss = pos.current_price + Decimal("100")  # Force SL trigger on current quote
    db_session.commit()

    closed_ids = order_engine.monitor_open_positions(db_session)
    assert pos.id in closed_ids

    db_session.refresh(pos)
    assert pos.status == "CLOSED"
    cfg.automation_paused = False
    db_session.commit()
