from app.engines.options_engine import black_scholes_greeks, calculate_option_payoff, select_smart_option_contract
from app.engines.strategy_engine import evaluate_strategy_on_candles, validate_strategy_config
from app.models.strategy import Strategy


def test_black_scholes_greeks_bounds():
    ce = black_scholes_greeks(spot=24300, strike=24300, time_to_expiry_years=7 / 365.0, iv=0.15, option_type="CE")
    pe = black_scholes_greeks(spot=24300, strike=24300, time_to_expiry_years=7 / 365.0, iv=0.15, option_type="PE")
    assert 0.4 < ce["delta"] < 0.7
    assert -0.7 < pe["delta"] < -0.3
    assert ce["gamma"] > 0 and ce["vega"] > 0 and ce["theta"] < 0
    assert ce["greeks_source"] == "THEORETICAL_BSM"


def test_option_payoff_and_smart_contract_selector(db_session):
    sel = select_smart_option_contract(db_session, underlying_symbol="NIFTY 50", option_type="CE", moneyness_pref="ATM")
    assert sel["selected"] is not None
    assert sel["selected"]["option_type"] == "CE"
    assert sel["selected"]["lot_size"] == 75

    # Impossible premium range rejects all and explains why
    bad = select_smart_option_contract(db_session, underlying_symbol="NIFTY 50", option_type="CE", min_premium=999999)
    assert bad["selected"] is None
    assert len(bad["rejected"]) > 0

    po = calculate_option_payoff([{"option_type": "CE", "side": "BUY", "strike": 24300, "premium": 150, "quantity": 75}], spot_price=24300)
    assert po["max_loss"] < 0 and po["max_profit"] > 0


def test_strategy_validation_and_templates_disabled(db_session):
    # All 15 templates must be disabled by default
    templates = db_session.query(Strategy).filter(Strategy.is_template == True).all()
    assert len(templates) == 15
    assert all(not t.is_enabled for t in templates)

    # Reject incomplete / contradictory strategy
    errs = validate_strategy_config("", [])
    assert len(errs) >= 2

    errs2 = validate_strategy_config(
        "Bad",
        [{"group_type": "ENTRY", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "gt", "right_operand_json": {"source": "PRICE", "field": "close"}}],
    )
    assert any("contradictory" in e.lower() for e in errs2)


def test_strategy_evaluation_on_completed_candles():
    candles = []
    # 25 bars falling then rising to trigger EMA(5) > EMA(12) crossover
    prices = [200 - i for i in range(15)] + [185 + i * 3 for i in range(15)]
    for i, p in enumerate(prices):
        candles.append({
            "trading_symbol": "NIFTY 50",
            "interval": "5m",
            "start_time": f"2026-04-15T10:{i:02d}:00+05:30",
            "open": p - 1,
            "high": p + 1,
            "low": p - 2,
            "close": p,
            "volume": 1000,
            "is_completed": True,
        })
    conds = [
        {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 5}, "field": "value"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 12}, "field": "value"}},
    ]
    sig = evaluate_strategy_on_candles("TestEMA", "BUY_CE", conds, candles)
    assert sig is not None
    assert sig["action"] == "BUY_CE"
    assert "TestEMA" in sig["reason"]
