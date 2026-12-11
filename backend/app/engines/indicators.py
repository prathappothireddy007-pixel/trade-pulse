from typing import Any, Optional
import numpy as np
import pandas as pd


def candles_to_df(candles: list[dict]) -> pd.DataFrame:
    if not candles:
        return pd.DataFrame(columns=["time", "start_time", "open", "high", "low", "close", "volume"])
    df = pd.DataFrame(candles)
    for col in ("open", "high", "low", "close", "volume"):
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce")
    return df.reset_index(drop=True)


def sma(series: pd.Series, period: int = 20) -> pd.Series:
    return series.rolling(window=period, min_periods=period).mean()


def ema(series: pd.Series, period: int = 20) -> pd.Series:
    return series.ewm(span=period, adjust=False, min_periods=period).mean()


def wma(series: pd.Series, period: int = 20) -> pd.Series:
    weights = np.arange(1, period + 1, dtype=float)
    return series.rolling(window=period).apply(lambda x: float(np.dot(x, weights) / weights.sum()), raw=True)


def true_range(df: pd.DataFrame) -> pd.Series:
    prev_close = df["close"].shift(1)
    tr1 = df["high"] - df["low"]
    tr2 = (df["high"] - prev_close).abs()
    tr3 = (df["low"] - prev_close).abs()
    return pd.concat([tr1, tr2, tr3], axis=1).max(axis=1)


def atr(df: pd.DataFrame, period: int = 14) -> pd.Series:
    tr = true_range(df)
    return tr.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()


def rsi(series: pd.Series, period: int = 14) -> pd.Series:
    delta = series.diff()
    gain = delta.clip(lower=0.0)
    loss = (-delta).clip(lower=0.0)
    avg_gain = gain.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
    avg_loss = loss.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    result = 100.0 - (100.0 / (1.0 + rs))
    result = result.where(avg_loss != 0.0, 100.0)
    result = result.where(~((avg_gain == 0.0) & (avg_loss == 0.0)), 50.0)
    return result


def macd(series: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9) -> dict[str, pd.Series]:
    ema_fast = ema(series, fast)
    ema_slow = ema(series, slow)
    macd_line = ema_fast - ema_slow
    signal_line = macd_line.ewm(span=signal, adjust=False, min_periods=signal).mean()
    hist = macd_line - signal_line
    return {"macd": macd_line, "signal": signal_line, "histogram": hist}


def stochastic(df: pd.DataFrame, k_period: int = 14, d_period: int = 3) -> dict[str, pd.Series]:
    lowest_low = df["low"].rolling(window=k_period, min_periods=k_period).min()
    highest_high = df["high"].rolling(window=k_period, min_periods=k_period).max()
    denom = (highest_high - lowest_low).replace(0.0, np.nan)
    k = 100.0 * ((df["close"] - lowest_low) / denom)
    d = k.rolling(window=d_period, min_periods=d_period).mean()
    return {"k": k, "d": d}


def roc(series: pd.Series, period: int = 12) -> pd.Series:
    prev = series.shift(period).replace(0.0, np.nan)
    return ((series - prev) / prev) * 100.0


def cci(df: pd.DataFrame, period: int = 20) -> pd.Series:
    tp = (df["high"] + df["low"] + df["close"]) / 3.0
    tp_sma = tp.rolling(window=period, min_periods=period).mean()
    mad = tp.rolling(window=period, min_periods=period).apply(lambda x: float(np.mean(np.abs(x - np.mean(x)))), raw=True)
    return (tp - tp_sma) / (0.015 * mad.replace(0.0, np.nan))


def bollinger_bands(series: pd.Series, period: int = 20, std_dev: float = 2.0) -> dict[str, pd.Series]:
    mid = sma(series, period)
    std = series.rolling(window=period, min_periods=period).std(ddof=0)
    upper = mid + std_dev * std
    lower = mid - std_dev * std
    bw = (upper - lower) / mid.replace(0.0, np.nan) * 100.0
    return {"upper": upper, "middle": mid, "lower": lower, "bandwidth": bw}


def keltner_channels(df: pd.DataFrame, ema_period: int = 20, atr_period: int = 10, multiplier: float = 1.5) -> dict[str, pd.Series]:
    mid = ema(df["close"], ema_period)
    a = atr(df, atr_period)
    return {"upper": mid + multiplier * a, "middle": mid, "lower": mid - multiplier * a}


def donchian_channels(df: pd.DataFrame, period: int = 20) -> dict[str, pd.Series]:
    upper = df["high"].rolling(window=period, min_periods=period).max()
    lower = df["low"].rolling(window=period, min_periods=period).min()
    mid = (upper + lower) / 2.0
    return {"upper": upper, "middle": mid, "lower": lower}


def supertrend(df: pd.DataFrame, period: int = 10, multiplier: float = 3.0) -> dict[str, pd.Series]:
    a = atr(df, period)
    hl2 = (df["high"] + df["low"]) / 2.0
    upper_basic = hl2 + multiplier * a
    lower_basic = hl2 - multiplier * a

    n = len(df)
    final_upper = upper_basic.copy()
    final_lower = lower_basic.copy()
    st = pd.Series(np.nan, index=df.index, dtype=float)
    direction = pd.Series(1, index=df.index, dtype=int)

    close = df["close"].values
    ub = upper_basic.values
    lb = lower_basic.values
    fu = np.copy(ub)
    fl = np.copy(lb)

    for i in range(1, n):
        if np.isnan(ub[i]) or np.isnan(lb[i]):
            continue
        if np.isnan(fu[i - 1]):
            fu[i] = ub[i]
            fl[i] = lb[i]
            st.iloc[i] = fl[i]
            direction.iloc[i] = 1
            continue
        fu[i] = ub[i] if (ub[i] < fu[i - 1] or close[i - 1] > fu[i - 1]) else fu[i - 1]
        fl[i] = lb[i] if (lb[i] > fl[i - 1] or close[i - 1] < fl[i - 1]) else fl[i - 1]

        prev_st = st.iloc[i - 1]
        if np.isnan(prev_st):
            if close[i] > fu[i]:
                direction.iloc[i] = 1
                st.iloc[i] = fl[i]
            else:
                direction.iloc[i] = -1
                st.iloc[i] = fu[i]
        elif prev_st == fu[i - 1]:
            if close[i] <= fu[i]:
                direction.iloc[i] = -1
                st.iloc[i] = fu[i]
            else:
                direction.iloc[i] = 1
                st.iloc[i] = fl[i]
        else:
            if close[i] >= fl[i]:
                direction.iloc[i] = 1
                st.iloc[i] = fl[i]
            else:
                direction.iloc[i] = -1
                st.iloc[i] = fu[i]

    return {"supertrend": st, "direction": direction}


def adx(df: pd.DataFrame, period: int = 14) -> dict[str, pd.Series]:
    high = df["high"]
    low = df["low"]
    up_move = high.diff()
    down_move = -low.diff()

    plus_dm = pd.Series(np.where((up_move > down_move) & (up_move > 0), up_move, 0.0), index=df.index)
    minus_dm = pd.Series(np.where((down_move > up_move) & (down_move > 0), down_move, 0.0), index=df.index)

    a = atr(df, period).replace(0.0, np.nan)
    plus_di = 100.0 * (plus_dm.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean() / a)
    minus_di = 100.0 * (minus_dm.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean() / a)
    dx = 100.0 * ((plus_di - minus_di).abs() / (plus_di + minus_di).replace(0.0, np.nan))
    adx_val = dx.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
    return {"adx": adx_val, "plus_di": plus_di, "minus_di": minus_di}


def parabolic_sar(df: pd.DataFrame, step: float = 0.02, max_step: float = 0.2) -> dict[str, pd.Series]:
    n = len(df)
    if n < 2:
        return {"psar": pd.Series(dtype=float), "trend": pd.Series(dtype=int)}
    high = df["high"].values
    low = df["low"].values
    psar = np.zeros(n)
    trend = np.ones(n, dtype=int)
    bull = True
    af = step
    ep = high[0]
    psar[0] = low[0]

    for i in range(1, n):
        prev_psar = psar[i - 1]
        if bull:
            cur_psar = prev_psar + af * (ep - prev_psar)
            if i >= 2:
                cur_psar = min(cur_psar, low[i - 1], low[i - 2])
            else:
                cur_psar = min(cur_psar, low[i - 1])
            if low[i] < cur_psar:
                bull = False
                cur_psar = ep
                ep = low[i]
                af = step
            else:
                if high[i] > ep:
                    ep = high[i]
                    af = min(af + step, max_step)
        else:
            cur_psar = prev_psar + af * (ep - prev_psar)
            if i >= 2:
                cur_psar = max(cur_psar, high[i - 1], high[i - 2])
            else:
                cur_psar = max(cur_psar, high[i - 1])
            if high[i] > cur_psar:
                bull = True
                cur_psar = ep
                ep = high[i]
                af = step
            else:
                if low[i] < ep:
                    ep = low[i]
                    af = min(af + step, max_step)
        psar[i] = cur_psar
        trend[i] = 1 if bull else -1

    return {"psar": pd.Series(psar, index=df.index), "trend": pd.Series(trend, index=df.index)}


def ichimoku(df: pd.DataFrame, tenkan: int = 9, kijun: int = 26, senkou_b: int = 52) -> dict[str, pd.Series]:
    tenkan_sen = (df["high"].rolling(tenkan).max() + df["low"].rolling(tenkan).min()) / 2.0
    kijun_sen = (df["high"].rolling(kijun).max() + df["low"].rolling(kijun).min()) / 2.0
    senkou_span_a = ((tenkan_sen + kijun_sen) / 2.0).shift(kijun)
    senkou_span_b = ((df["high"].rolling(senkou_b).max() + df["low"].rolling(senkou_b).min()) / 2.0).shift(kijun)
    chikou_span = df["close"].shift(-kijun)
    return {
        "tenkan_sen": tenkan_sen,
        "kijun_sen": kijun_sen,
        "senkou_span_a": senkou_span_a,
        "senkou_span_b": senkou_span_b,
        "chikou_span": chikou_span,
    }


def vwap(df: pd.DataFrame) -> pd.Series:
    """Intraday session-resetting VWAP when start_time is present; cumulative fallback otherwise."""
    tp = (df["high"] + df["low"] + df["close"]) / 3.0
    vol = df["volume"].fillna(0.0).clip(lower=0.0)
    if "start_time" in df.columns and df["start_time"].notna().all():
        dates = pd.to_datetime(df["start_time"]).dt.strftime("%Y-%m-%d")
        cum_pv = (tp * vol).groupby(dates).cumsum()
        cum_v = vol.groupby(dates).cumsum().replace(0.0, np.nan)
        return (cum_pv / cum_v).ffill().fillna(tp)
    cum_v = vol.cumsum().replace(0.0, np.nan)
    return ((tp * vol).cumsum() / cum_v).ffill().fillna(tp)


def obv(df: pd.DataFrame) -> pd.Series:
    direction = np.sign(df["close"].diff()).fillna(0.0)
    return (direction * df["volume"].fillna(0.0)).cumsum()


def volume_sma(df: pd.DataFrame, period: int = 20) -> pd.Series:
    return df["volume"].fillna(0.0).rolling(window=period, min_periods=1).mean()


def mfi(df: pd.DataFrame, period: int = 14) -> pd.Series:
    tp = (df["high"] + df["low"] + df["close"]) / 3.0
    raw_mf = tp * df["volume"].fillna(0.0)
    diff = tp.diff()
    pos_mf = pd.Series(np.where(diff > 0, raw_mf, 0.0), index=df.index).rolling(period, min_periods=period).sum()
    neg_mf = pd.Series(np.where(diff < 0, raw_mf, 0.0), index=df.index).rolling(period, min_periods=period).sum()
    mfr = pos_mf / neg_mf.replace(0.0, np.nan)
    res = 100.0 - (100.0 / (1.0 + mfr))
    return res.where(neg_mf != 0.0, 100.0)


def compute_indicator_series(df: pd.DataFrame, indicator_type: str, params: Optional[dict[str, Any]] = None) -> dict[str, list[Optional[float]]]:
    p = params or {}
    ind = indicator_type.upper()

    def _to_list(s: pd.Series) -> list[Optional[float]]:
        return [None if (pd.isna(v) or np.isinf(v)) else round(float(v), 4) for v in s]

    if ind == "SMA":
        return {"value": _to_list(sma(df["close"], int(p.get("period", 20))))}
    if ind == "EMA":
        return {"value": _to_list(ema(df["close"], int(p.get("period", 20))))}
    if ind == "WMA":
        return {"value": _to_list(wma(df["close"], int(p.get("period", 20))))}
    if ind == "SUPERTREND":
        res = supertrend(df, int(p.get("period", 10)), float(p.get("multiplier", 3.0)))
        return {"supertrend": _to_list(res["supertrend"]), "direction": _to_list(res["direction"])}
    if ind == "ADX":
        res = adx(df, int(p.get("period", 14)))
        return {k: _to_list(v) for k, v in res.items()}
    if ind == "PSAR":
        res = parabolic_sar(df, float(p.get("step", 0.02)), float(p.get("max_step", 0.2)))
        return {k: _to_list(v) for k, v in res.items()}
    if ind == "ICHIMOKU":
        res = ichimoku(df, int(p.get("tenkan", 9)), int(p.get("kijun", 26)), int(p.get("senkou_b", 52)))
        return {k: _to_list(v) for k, v in res.items()}
    if ind == "RSI":
        return {"value": _to_list(rsi(df["close"], int(p.get("period", 14))))}
    if ind == "MACD":
        res = macd(df["close"], int(p.get("fast", 12)), int(p.get("slow", 26)), int(p.get("signal", 9)))
        return {k: _to_list(v) for k, v in res.items()}
    if ind == "STOCHASTIC":
        res = stochastic(df, int(p.get("k_period", 14)), int(p.get("d_period", 3)))
        return {k: _to_list(v) for k, v in res.items()}
    if ind == "ROC":
        return {"value": _to_list(roc(df["close"], int(p.get("period", 12))))}
    if ind == "CCI":
        return {"value": _to_list(cci(df, int(p.get("period", 20))))}
    if ind == "BOLLINGER":
        res = bollinger_bands(df["close"], int(p.get("period", 20)), float(p.get("std_dev", 2.0)))
        return {k: _to_list(v) for k, v in res.items()}
    if ind == "ATR":
        return {"value": _to_list(atr(df, int(p.get("period", 14))))}
    if ind == "KELTNER":
        res = keltner_channels(df, int(p.get("ema_period", 20)), int(p.get("atr_period", 10)), float(p.get("multiplier", 1.5)))
        return {k: _to_list(v) for k, v in res.items()}
    if ind == "DONCHIAN":
        res = donchian_channels(df, int(p.get("period", 20)))
        return {k: _to_list(v) for k, v in res.items()}
    if ind == "VWAP":
        return {"value": _to_list(vwap(df))}
    if ind == "OBV":
        return {"value": _to_list(obv(df))}
    if ind == "VOLUME_SMA":
        return {"value": _to_list(volume_sma(df, int(p.get("period", 20))))}
    if ind == "MFI":
        return {"value": _to_list(mfi(df, int(p.get("period", 14))))}
    raise ValueError(f"Unsupported indicator: {indicator_type}")


def detect_candlestick_patterns(candles: list[dict]) -> list[dict]:
    """
    Deterministic candlestick pattern detection across 14 classic formations.
    Patterns describe historical price geometry only and are not predictive guarantees.
    """
    if len(candles) < 3:
        return []
    df = candles_to_df(candles)
    vol_avg = volume_sma(df, 20)
    detections: list[dict] = []

    for i in range(2, len(candles)):
        c = candles[i]
        p1 = candles[i - 1]
        p2 = candles[i - 2]

        o, h, l, cl = float(c["open"]), float(c["high"]), float(c["low"]), float(c["close"])
        po, ph, pl, pcl = float(p1["open"]), float(p1["high"]), float(p1["low"]), float(p1["close"])
        p2o, p2cl = float(p2["open"]), float(p2["close"])

        rng = max(h - l, 1e-6)
        body = abs(cl - o)
        upper_wick = h - max(o, cl)
        lower_wick = min(o, cl) - l
        p_body = abs(pcl - po)
        p2_body = abs(p2cl - p2o)
        vol = float(c.get("volume", 0))
        v_avg = float(vol_avg.iloc[i]) if not pd.isna(vol_avg.iloc[i]) else 0.0
        vol_confirmed = vol >= v_avg and v_avg > 0

        def _add(name: str, bias: str, explanation: str):
            detections.append({
                "index": i,
                "time": c.get("time"),
                "start_time": c.get("start_time"),
                "pattern": name,
                "bias": bias,
                "explanation": f"{explanation} (Observation only; not a guarantee of future price direction.)",
                "volume_confirmed": vol_confirmed,
            })

        # 1. Doji
        if body <= 0.1 * rng:
            _add("Doji", "NEUTRAL", "Open and close are nearly equal, showing session indecision.")

        # 2. Marubozu
        if body >= 0.85 * rng:
            if cl > o:
                _add("Bullish Marubozu", "BULLISH", "Strong bullish body spanning almost the entire high-low range with minimal wicks.")
            else:
                _add("Bearish Marubozu", "BEARISH", "Strong bearish body spanning almost the entire high-low range with minimal wicks.")

        # 3. Hammer / Hanging Man
        if lower_wick >= 2.0 * max(body, 0.01 * rng) and upper_wick <= 0.15 * rng and body <= 0.35 * rng:
            if pcl < po:
                _add("Hammer", "BULLISH", "Long lower wick after a down bar indicating intraday rejection of lower prices.")
            else:
                _add("Hanging Man", "BEARISH", "Long lower wick appearing after an up bar, signaling potential supply pressure.")

        # 4. Inverted Hammer / Shooting Star
        if upper_wick >= 2.0 * max(body, 0.01 * rng) and lower_wick <= 0.15 * rng and body <= 0.35 * rng:
            if pcl < po:
                _add("Inverted Hammer", "BULLISH", "Long upper wick after a decline showing early buying attempts.")
            else:
                _add("Shooting Star", "BEARISH", "Long upper wick after an advance showing rejection at higher levels.")

        # 5. Bullish / Bearish Engulfing
        if pcl < po and cl > o and o <= pcl and cl >= po and body > p_body:
            _add("Bullish Engulfing", "BULLISH", "Bullish candle body completely engulfs the prior bearish candle body.")
        if pcl > po and cl < o and o >= pcl and cl <= po and body > p_body:
            _add("Bearish Engulfing", "BEARISH", "Bearish candle body completely engulfs the prior bullish candle body.")

        # 6. Harami
        if p_body > 0 and body < 0.6 * p_body and max(o, cl) <= max(po, pcl) and min(o, cl) >= min(po, pcl):
            bias = "BULLISH" if (pcl < po and cl > o) else ("BEARISH" if (pcl > po and cl < o) else "NEUTRAL")
            _add("Harami", bias, "Candle body sits completely inside the prior larger candle body, signaling pause/contraction.")

        # 7. Inside Bar
        if h < ph and l > pl:
            _add("Inside Bar", "NEUTRAL", "High is lower and low is higher than the prior candle, showing range compression.")

        # 8. Morning Star / Evening Star
        if p2cl < p2o and p_body <= 0.35 * p2_body and cl > o and cl > (p2o + p2cl) / 2.0:
            _add("Morning Star", "BULLISH", "Three-bar reversal: bearish bar, small indecision bar, and strong bullish recovery above midpoint.")
        if p2cl > p2o and p_body <= 0.35 * p2_body and cl < o and cl < (p2o + p2cl) / 2.0:
            _add("Evening Star", "BEARISH", "Three-bar reversal: bullish bar, small indecision bar, and strong bearish close below midpoint.")

        # 9. Three White Soldiers / Three Black Crows
        if p2cl > p2o and pcl > po and cl > o and pcl > p2cl and cl > pcl and body >= 0.5 * rng:
            _add("Three White Soldiers", "BULLISH", "Three consecutive strong bullish candles with progressively higher closes.")
        if p2cl < p2o and pcl < po and cl < o and pcl < p2cl and cl < pcl and body >= 0.5 * rng:
            _add("Three Black Crows", "BEARISH", "Three consecutive strong bearish candles with progressively lower closes.")

    return detections
