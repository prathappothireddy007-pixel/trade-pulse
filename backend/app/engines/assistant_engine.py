from typing import Any
from sqlalchemy.orm import Session

from app.core.market_hours import get_market_status, now_ist
from app.engines.indicators import candles_to_df, compute_indicator_series, detect_candlestick_patterns
from app.engines.market_data import market_data_engine
from app.engines.portfolio_engine import get_portfolio_summary
from app.engines.risk_engine import risk_engine
from app.models.strategy import TradingSignal


def generate_assistant_analysis(db: Session, user_id: int, symbol: str = "NIFTY 50", execution_mode: str = "PAPER", question: str = "") -> dict[str, Any]:
    """
    Deterministic, rule-grounded Smart Analysis Assistant.
    Uses only verified application data, never invents numbers, never submits orders,
    and requires zero paid external AI APIs.
    """
    quote = market_data_engine.get_quote(symbol)
    candles = market_data_engine.get_candles(db, symbol, interval="5m", limit=100)
    mkt_status = get_market_status()
    portfolio = get_portfolio_summary(db, user_id, execution_mode)
    risk_cfg = risk_engine.get_or_create_config(db, user_id)

    recent_signals = (
        db.query(TradingSignal)
        .filter(TradingSignal.user_id == user_id)
        .order_by(TradingSignal.created_at.desc())
        .limit(5)
        .all()
    )

    indicators_summary = {}
    patterns = []
    if len(candles) >= 25:
        df = candles_to_df(candles)
        ema9 = compute_indicator_series(df, "EMA", {"period": 9})["value"][-1]
        ema21 = compute_indicator_series(df, "EMA", {"period": 21})["value"][-1]
        rsi14 = compute_indicator_series(df, "RSI", {"period": 14})["value"][-1]
        vwap_val = compute_indicator_series(df, "VWAP", {})["value"][-1]
        st = compute_indicator_series(df, "SUPERTREND", {"period": 10, "multiplier": 3.0})
        indicators_summary = {
            "ema_9": ema9,
            "ema_21": ema21,
            "rsi_14": rsi14,
            "vwap": vwap_val,
            "supertrend_direction": "BULLISH" if (st["direction"][-1] or 1) > 0 else "BEARISH",
        }
        patterns = detect_candlestick_patterns(candles)[-3:]

    lines = [
        f"Analysis for {symbol} ({mkt_status.ist_time} | Session: {mkt_status.session_name})",
        f"Data Source: {(quote or {}).get('provider', 'HISTORICAL_REPLAY')} ({'Simulated Replay' if (quote or {}).get('is_simulated', True) else 'Live Exchange'})",
    ]
    if quote:
        lines.append(f"Spot/LTP: ₹{quote['ltp']} ({quote['change']:+.2f}, {quote['change_pct']:+.2f}%) | Trend: {quote['trend']}")
    if indicators_summary:
        lines.append(
            f"5m Indicators: EMA(9)={indicators_summary['ema_9']}, EMA(21)={indicators_summary['ema_21']}, "
            f"RSI(14)={indicators_summary['rsi_14']}, VWAP={indicators_summary['vwap']}, "
            f"Supertrend={indicators_summary['supertrend_direction']}."
        )
    if patterns:
        lines.append("Recent Candlestick Formations: " + ", ".join(f"{p['pattern']} ({p['bias']})" for p in patterns))

    lines.append(
        f"Portfolio & Risk ({execution_mode} Mode): Open Positions={len(portfolio['open_positions'])}, "
        f"Exposure=₹{portfolio['capital_exposure']:,.2f} / Max ₹{float(risk_cfg.max_capital_exposure):,.2f}, "
        f"Today's P&L=₹{portfolio['today_pnl']:,.2f}, Automation={'PAUSED' if risk_cfg.automation_paused else 'ACTIVE'}."
    )
    if recent_signals:
        latest = recent_signals[0]
        lines.append(f"Latest Signal: {latest.action} on {latest.trading_symbol} ({latest.status}) — {latest.reason}")

    return {
        "symbol": symbol,
        "timestamp": now_ist().isoformat(),
        "data_source": (quote or {}).get("provider", "HISTORICAL_REPLAY"),
        "is_simulated": (quote or {}).get("is_simulated", True),
        "question": question,
        "summary": "\n".join(lines),
        "indicators": indicators_summary,
        "patterns": patterns,
        "disclaimer": "Informational analysis based solely on current platform records. Does not predict future returns or execute orders.",
    }
