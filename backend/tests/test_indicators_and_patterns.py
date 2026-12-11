import pandas as pd

from app.engines.indicators import (
    atr,
    bollinger_bands,
    compute_indicator_series,
    detect_candlestick_patterns,
    ema,
    macd,
    rsi,
    sma,
    supertrend,
    vwap,
)


def _sample_df():
    closes = [100 + i * 1.5 for i in range(40)]
    rows = []
    for i, c in enumerate(closes):
        rows.append({
            "time": 1700000000 + i * 300,
            "start_time": f"2026-04-15T09:{15 + (i % 40):02d}:00+05:30",
            "open": c - 0.5,
            "high": c + 1.2,
            "low": c - 1.0,
            "close": c,
            "volume": 1000 + i * 50,
        })
    return pd.DataFrame(rows)


def test_sma_ema_rsi_and_all_indicators():
    df = _sample_df()
    s5 = sma(df["close"], 5)
    assert round(float(s5.iloc[4]), 2) == round(sum(df["close"].iloc[:5]) / 5, 2)

    e9 = ema(df["close"], 9)
    assert e9.iloc[-1] > e9.iloc[10]

    r14 = rsi(df["close"], 14)
    # Strictly monotonic rising series -> RSI approaches 100
    assert float(r14.iloc[-1]) > 90.0

    bb = bollinger_bands(df["close"], 20, 2.0)
    assert bb["upper"].iloc[-1] > bb["middle"].iloc[-1] > bb["lower"].iloc[-1]

    m = macd(df["close"])
    assert len(m["macd"]) == len(df)

    st = supertrend(df, 10, 3.0)
    assert int(st["direction"].iloc[-1]) == 1

    vw = vwap(df)
    assert float(vw.iloc[-1]) > 100.0

    for ind_name in ("WMA", "ADX", "PSAR", "ICHIMOKU", "STOCHASTIC", "ROC", "CCI", "ATR", "KELTNER", "DONCHIAN", "OBV", "VOLUME_SMA", "MFI"):
        res = compute_indicator_series(df, ind_name)
        assert isinstance(res, dict) and len(res) > 0


def test_candlestick_pattern_detection():
    candles = [
        {"time": 1, "start_time": "2026-04-15T09:15:00+05:30", "open": 105, "high": 106, "low": 99, "close": 100, "volume": 1000},
        {"time": 2, "start_time": "2026-04-15T09:20:00+05:30", "open": 100, "high": 101, "low": 95, "close": 96, "volume": 1200},
        {"time": 3, "start_time": "2026-04-15T09:25:00+05:30", "open": 95, "high": 103, "low": 94, "close": 102, "volume": 2500},  # Bullish Engulfing
    ]
    pats = detect_candlestick_patterns(candles)
    names = {p["pattern"] for p in pats}
    assert "Bullish Engulfing" in names
