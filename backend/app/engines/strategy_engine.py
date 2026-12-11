from typing import Any, Optional
import pandas as pd

from app.engines.indicators import candles_to_df, compute_indicator_series

VALID_OPERATORS = {
    "gt",
    "lt",
    "eq",
    "crosses_above",
    "crosses_below",
    "increasing",
    "decreasing",
    "within_range",
}

EDUCATIONAL_TEMPLATES: list[dict[str, Any]] = [
    {
        "template_key": "ema_crossover",
        "name": "EMA 9 / 21 Crossover (Educational)",
        "description": "Triggers bullish signal when fast EMA(9) crosses above slow EMA(21) on completed 5m candles; bearish on cross below. Disabled by default for testing in Paper/Backtest mode.",
        "trade_direction": "BOTH",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 9}, "field": "value"}, "operator": "crosses_above", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 21}, "field": "value"}},
        ],
        "exit_conditions": [
            {"group_type": "EXIT", "logic_operator": "OR", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 9}, "field": "value"}, "operator": "crosses_below", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 21}, "field": "value"}},
        ],
    },
    {
        "template_key": "rsi_momentum",
        "name": "RSI Reversal & Momentum (Educational)",
        "description": "Checks RSI(14) crossing above 35 with price above EMA(20) for bullish momentum.",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "RSI", "params": {"period": 14}, "field": "value"}, "operator": "crosses_above", "right_operand_json": {"source": "CONSTANT", "value": 35}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 20}, "field": "value"}},
        ],
        "exit_conditions": [
            {"group_type": "EXIT", "logic_operator": "OR", "left_operand_json": {"source": "INDICATOR", "indicator": "RSI", "params": {"period": 14}, "field": "value"}, "operator": "gt", "right_operand_json": {"source": "CONSTANT", "value": 72}},
        ],
    },
    {
        "template_key": "supertrend_trend",
        "name": "Supertrend (10, 3) Trend Follower",
        "description": "Enters long Call when close rises above Supertrend(10,3) and ADX > 18.",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "crosses_above", "right_operand_json": {"source": "INDICATOR", "indicator": "SUPERTREND", "params": {"period": 10, "multiplier": 3.0}, "field": "supertrend"}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "ADX", "params": {"period": 14}, "field": "adx"}, "operator": "gt", "right_operand_json": {"source": "CONSTANT", "value": 18}},
        ],
        "exit_conditions": [
            {"group_type": "EXIT", "logic_operator": "OR", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "crosses_below", "right_operand_json": {"source": "INDICATOR", "indicator": "SUPERTREND", "params": {"period": 10, "multiplier": 3.0}, "field": "supertrend"}},
        ],
    },
    {
        "template_key": "vwap_intraday",
        "name": "VWAP Intraday Breakout",
        "description": "Buys Call when 5m close crosses above session VWAP with rising volume.",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "crosses_above", "right_operand_json": {"source": "INDICATOR", "indicator": "VWAP", "params": {}, "field": "value"}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "PRICE", "field": "volume"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "VOLUME_SMA", "params": {"period": 20}, "field": "value"}},
        ],
        "exit_conditions": [
            {"group_type": "EXIT", "logic_operator": "OR", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "crosses_below", "right_operand_json": {"source": "INDICATOR", "indicator": "VWAP", "params": {}, "field": "value"}},
        ],
    },
    {
        "template_key": "macd_crossover",
        "name": "MACD Signal Line Crossover",
        "description": "Triggers when MACD line crosses above Signal line.",
        "trade_direction": "BOTH",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "MACD", "params": {"fast": 12, "slow": 26, "signal": 9}, "field": "macd"}, "operator": "crosses_above", "right_operand_json": {"source": "INDICATOR", "indicator": "MACD", "params": {"fast": 12, "slow": 26, "signal": 9}, "field": "signal"}},
        ],
        "exit_conditions": [
            {"group_type": "EXIT", "logic_operator": "OR", "left_operand_json": {"source": "INDICATOR", "indicator": "MACD", "params": {"fast": 12, "slow": 26, "signal": 9}, "field": "macd"}, "operator": "crosses_below", "right_operand_json": {"source": "INDICATOR", "indicator": "MACD", "params": {"fast": 12, "slow": 26, "signal": 9}, "field": "signal"}},
        ],
    },
    {
        "template_key": "bollinger_breakout",
        "name": "Bollinger Bands Upper Breakout",
        "description": "Signals momentum expansion when close breaks above upper Bollinger Band (20, 2).",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "crosses_above", "right_operand_json": {"source": "INDICATOR", "indicator": "BOLLINGER", "params": {"period": 20, "std_dev": 2.0}, "field": "upper"}},
        ],
        "exit_conditions": [
            {"group_type": "EXIT", "logic_operator": "OR", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "lt", "right_operand_json": {"source": "INDICATOR", "indicator": "BOLLINGER", "params": {"period": 20, "std_dev": 2.0}, "field": "middle"}},
        ],
    },
    {
        "template_key": "opening_range_breakout",
        "name": "Opening Range Breakout (ORB 15m Proxy)",
        "description": "Donchian(3) breakout aligned with VWAP direction on 5m candles.",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "VWAP", "params": {}, "field": "value"}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "ROC", "params": {"period": 3}, "field": "value"}, "operator": "gt", "right_operand_json": {"source": "CONSTANT", "value": 0.15}},
        ],
        "exit_conditions": [
            {"group_type": "EXIT", "logic_operator": "OR", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "lt", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 9}, "field": "value"}},
        ],
    },
    {
        "template_key": "price_action_momentum",
        "name": "Price Action Trend Continuation",
        "description": "Close above EMA(20) and EMA(20) increasing across bars.",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 20}, "field": "value"}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 20}, "field": "value"}, "operator": "increasing", "right_operand_json": {"source": "CONSTANT", "value": 0}},
        ],
        "exit_conditions": [],
    },
    {
        "template_key": "sr_breakout",
        "name": "Donchian Support & Resistance Breakout",
        "description": "Triggers on Donchian(20) channel breakout confirmed by ADX > 20.",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "DONCHIAN", "params": {"period": 20}, "field": "middle"}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "ADX", "params": {"period": 14}, "field": "adx"}, "operator": "gt", "right_operand_json": {"source": "CONSTANT", "value": 20}},
        ],
        "exit_conditions": [],
    },
    {
        "template_key": "trend_following",
        "name": "Triple EMA Trend Following (9/21/50)",
        "description": "Confirms aligned uptrend: EMA(9) > EMA(21) and EMA(21) > EMA(50).",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 9}, "field": "value"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 21}, "field": "value"}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 21}, "field": "value"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 50}, "field": "value"}},
        ],
        "exit_conditions": [],
    },
    {
        "template_key": "momentum_cci_mfi",
        "name": "CCI & MFI Momentum Confirmation",
        "description": "CCI(20) > 100 paired with Money Flow Index > 55.",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "CCI", "params": {"period": 20}, "field": "value"}, "operator": "gt", "right_operand_json": {"source": "CONSTANT", "value": 100}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "MFI", "params": {"period": 14}, "field": "value"}, "operator": "gt", "right_operand_json": {"source": "CONSTANT", "value": 55}},
        ],
        "exit_conditions": [],
    },
    {
        "template_key": "pullback_strategy",
        "name": "Pullback to EMA(21) in Uptrend",
        "description": "RSI in healthy pullback range [42, 58] while close stays above SMA(50).",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "RSI", "params": {"period": 14}, "field": "value"}, "operator": "within_range", "right_operand_json": {"source": "RANGE", "min": 42, "max": 58}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "SMA", "params": {"period": 50}, "field": "value"}},
        ],
        "exit_conditions": [],
    },
    {
        "template_key": "multi_indicator_confirm",
        "name": "Multi-Indicator Confirmation (EMA + RSI + VWAP)",
        "description": "Requires EMA(9) > EMA(21), RSI(14) > 52, and Close > VWAP.",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 9}, "field": "value"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 21}, "field": "value"}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "RSI", "params": {"period": 14}, "field": "value"}, "operator": "gt", "right_operand_json": {"source": "CONSTANT", "value": 52}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "VWAP", "params": {}, "field": "value"}},
        ],
        "exit_conditions": [],
    },
    {
        "template_key": "multi_timeframe",
        "name": "Multi-Timeframe Trend Alignment",
        "description": "5m EMA(9) crossover confirmed against higher-period SMA(50) structural bias.",
        "trade_direction": "BUY_CE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 9}, "field": "value"}, "operator": "crosses_above", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 21}, "field": "value"}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "PRICE", "field": "close"}, "operator": "gt", "right_operand_json": {"source": "INDICATOR", "indicator": "SMA", "params": {"period": 50}, "field": "value"}},
        ],
        "exit_conditions": [],
    },
    {
        "template_key": "bearish_put_momentum",
        "name": "Bearish Put Breakdown (EMA + RSI)",
        "description": "Triggers Buy Put (PE) when EMA(9) crosses below EMA(21) and RSI < 48.",
        "trade_direction": "BUY_PE",
        "entry_logic": "AND",
        "conditions": [
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 9}, "field": "value"}, "operator": "crosses_below", "right_operand_json": {"source": "INDICATOR", "indicator": "EMA", "params": {"period": 21}, "field": "value"}},
            {"group_type": "ENTRY", "logic_operator": "AND", "left_operand_json": {"source": "INDICATOR", "indicator": "RSI", "params": {"period": 14}, "field": "value"}, "operator": "lt", "right_operand_json": {"source": "CONSTANT", "value": 48}},
        ],
        "exit_conditions": [],
    },
]


def validate_strategy_config(name: str, conditions: list[dict]) -> list[str]:
    errors: list[str] = []
    if not name or not name.strip():
        errors.append("Strategy name is required.")
    entry_conds = [c for c in conditions if c.get("group_type", "ENTRY") == "ENTRY"]
    if not entry_conds:
        errors.append("At least one ENTRY condition is required.")
    for idx, c in enumerate(conditions):
        op = c.get("operator")
        if op not in VALID_OPERATORS:
            errors.append(f"Condition #{idx + 1}: invalid operator '{op}'.")
        left = c.get("left_operand_json") or {}
        right = c.get("right_operand_json") or {}
        if not left.get("source"):
            errors.append(f"Condition #{idx + 1}: missing left operand source.")
        if op not in ("increasing", "decreasing") and not right.get("source"):
            errors.append(f"Condition #{idx + 1}: missing right operand source.")
        if op == "within_range":
            r_min = right.get("min")
            r_max = right.get("max")
            if r_min is None or r_max is None or float(r_min) >= float(r_max):
                errors.append(f"Condition #{idx + 1}: within_range requires min < max.")
        # Check contradictory identical operands
        if left == right and op in ("gt", "lt", "crosses_above", "crosses_below"):
            errors.append(f"Condition #{idx + 1}: contradictory comparison between identical operands.")
    return errors


def _resolve_operand_series(df: pd.DataFrame, operand: dict, cache: dict[str, list[Optional[float]]]) -> list[Optional[float]]:
    src = (operand.get("source") or "PRICE").upper()
    if src == "CONSTANT":
        val = float(operand.get("value", 0))
        return [val] * len(df)
    if src == "PRICE":
        field = operand.get("field", "close").lower()
        if field not in df.columns:
            field = "close"
        return [None if pd.isna(v) else float(v) for v in df[field]]
    if src == "INDICATOR":
        ind = operand.get("indicator", "EMA").upper()
        params = operand.get("params") or {}
        field = operand.get("field", "value")
        cache_key = f"{ind}:{sorted(params.items())}:{field}"
        if cache_key not in cache:
            res = compute_indicator_series(df, ind, params)
            series_list = res.get(field) or next(iter(res.values()))
            cache[cache_key] = series_list
        return cache[cache_key]
    return [None] * len(df)


def _format_operand(op: dict) -> str:
    src = (op.get("source") or "").upper()
    if src == "CONSTANT":
        return str(op.get("value", 0))
    if src == "RANGE":
        return f"[{op.get('min')}, {op.get('max')}]"
    if src == "PRICE":
        return f"Price.{op.get('field', 'close')}"
    if src == "INDICATOR":
        ind = op.get("indicator", "IND")
        params = op.get("params") or {}
        p_str = ",".join(f"{v}" for v in params.values())
        return f"{ind}({p_str})" if p_str else ind
    return "Operand"


def evaluate_conditions_at_index(
    df: pd.DataFrame,
    conditions: list[dict],
    idx: int,
    cache: Optional[dict[str, list[Optional[float]]]] = None,
) -> tuple[bool, list[str], dict[str, float]]:
    if idx < 1 or idx >= len(df) or not conditions:
        return False, [], {}

    ind_cache = cache if cache is not None else {}
    results: list[tuple[bool, str]] = []
    snapshot: dict[str, float] = {"close": round(float(df["close"].iloc[idx]), 2)}

    for cond in conditions:
        left_op = cond["left_operand_json"]
        right_op = cond.get("right_operand_json") or {}
        operator = cond["operator"]

        l_series = _resolve_operand_series(df, left_op, ind_cache)
        l_cur = l_series[idx]
        l_prev = l_series[idx - 1]
        if l_cur is None:
            results.append((False, f"{_format_operand(left_op)} unavailable"))
            continue

        snapshot[_format_operand(left_op)] = round(l_cur, 2)

        if operator == "increasing":
            passed = l_prev is not None and l_cur > l_prev
            desc = f"{_format_operand(left_op)}={l_cur:.2f} increasing (prev={l_prev:.2f})" if l_prev is not None else "insufficient history"
            results.append((passed, desc))
            continue
        if operator == "decreasing":
            passed = l_prev is not None and l_cur < l_prev
            desc = f"{_format_operand(left_op)}={l_cur:.2f} decreasing (prev={l_prev:.2f})" if l_prev is not None else "insufficient history"
            results.append((passed, desc))
            continue
        if operator == "within_range":
            r_min = float(right_op.get("min", 0))
            r_max = float(right_op.get("max", 100))
            passed = r_min <= l_cur <= r_max
            results.append((passed, f"{_format_operand(left_op)}={l_cur:.2f} in [{r_min}, {r_max}]"))
            continue

        r_series = _resolve_operand_series(df, right_op, ind_cache)
        r_cur = r_series[idx]
        r_prev = r_series[idx - 1]
        if r_cur is None:
            results.append((False, f"{_format_operand(right_op)} unavailable"))
            continue

        snapshot[_format_operand(right_op)] = round(r_cur, 2)

        passed = False
        if operator == "gt":
            passed = l_cur > r_cur
        elif operator == "lt":
            passed = l_cur < r_cur
        elif operator == "eq":
            passed = abs(l_cur - r_cur) < 1e-4
        elif operator == "crosses_above":
            passed = l_prev is not None and r_prev is not None and l_prev <= r_prev and l_cur > r_cur
        elif operator == "crosses_below":
            passed = l_prev is not None and r_prev is not None and l_prev >= r_prev and l_cur < r_cur

        desc = f"{_format_operand(left_op)}({l_cur:.2f}) {operator} {_format_operand(right_op)}({r_cur:.2f})"
        results.append((passed, desc))

    if not results:
        return False, [], snapshot

    # Combine with AND/OR (default group logic from first condition)
    logic = (conditions[0].get("logic_operator") or "AND").upper()
    if logic == "OR":
        matched = any(r[0] for r in results)
    else:
        matched = all(r[0] for r in results)

    reasons = [r[1] for r in results if r[0]]
    return matched, reasons, snapshot


def evaluate_strategy_on_candles(
    strategy_name: str,
    trade_direction: str,
    conditions: list[dict],
    candles: list[dict],
    evaluate_intrabar: bool = False,
) -> Optional[dict[str, Any]]:
    """
    Evaluates a strategy on candles (default: latest COMPLETED candle only to prevent repaint/duplicate signals).
    """
    if len(candles) < 3:
        return None

    target_candles = candles if evaluate_intrabar else [c for c in candles if c.get("is_completed", True)]
    if len(target_candles) < 3:
        return None

    df = candles_to_df(target_candles)
    idx = len(df) - 1
    cache: dict[str, list[Optional[float]]] = {}

    entry_conds = [c for c in conditions if c.get("group_type", "ENTRY") == "ENTRY"]
    exit_conds = [c for c in conditions if c.get("group_type") == "EXIT"]

    matched_entry, entry_reasons, snapshot = evaluate_conditions_at_index(df, entry_conds, idx, cache)
    if matched_entry:
        action = "BUY_PE" if trade_direction == "BUY_PE" else ("BUY" if trade_direction == "LONG_EQ" else "BUY_CE")
        return {
            "action": action,
            "candle_start_time": target_candles[idx]["start_time"],
            "signal_price": float(target_candles[idx]["close"]),
            "reason": f"[{strategy_name}] Entry conditions satisfied on completed candle: " + "; ".join(entry_reasons),
            "indicators_snapshot": snapshot,
        }

    if exit_conds:
        matched_exit, exit_reasons, ex_snap = evaluate_conditions_at_index(df, exit_conds, idx, cache)
        if matched_exit:
            return {
                "action": "EXIT",
                "candle_start_time": target_candles[idx]["start_time"],
                "signal_price": float(target_candles[idx]["close"]),
                "reason": f"[{strategy_name}] Exit conditions satisfied on completed candle: " + "; ".join(exit_reasons),
                "indicators_snapshot": ex_snap,
            }

    return None
