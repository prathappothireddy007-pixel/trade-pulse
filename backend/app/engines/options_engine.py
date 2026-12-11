from datetime import date, datetime
import math
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.core.market_hours import now_ist
from app.engines.market_data import market_data_engine
from app.models.market import Instrument

RISK_FREE_RATE = 0.065  # 6.5% RBI T-bill / MIBOR proxy, documented assumption


def _norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def _norm_pdf(x: float) -> float:
    return math.exp(-0.5 * x * x) / math.sqrt(2.0 * math.pi)


def black_scholes_greeks(
    spot: float,
    strike: float,
    time_to_expiry_years: float,
    iv: float,
    option_type: str,  # CE | PE
    rate: float = RISK_FREE_RATE,
) -> dict[str, Any]:
    """
    Theoretical European Black-Scholes-Merton price & Greeks.
    Clearly labeled as theoretical using documented assumptions (r=6.5%, continuous compounding, zero dividend).
    """
    t = max(time_to_expiry_years, 1.0 / (365.0 * 24.0))  # floor 1 hour
    sigma = max(iv, 0.01)
    sqrt_t = math.sqrt(t)
    d1 = (math.log(max(spot, 1e-6) / max(strike, 1e-6)) + (rate + 0.5 * sigma * sigma) * t) / (sigma * sqrt_t)
    d2 = d1 - sigma * sqrt_t

    is_call = option_type.upper() == "CE"
    if is_call:
        price = spot * _norm_cdf(d1) - strike * math.exp(-rate * t) * _norm_cdf(d2)
        delta = _norm_cdf(d1)
        theta_annual = -(spot * _norm_pdf(d1) * sigma) / (2.0 * sqrt_t) - rate * strike * math.exp(-rate * t) * _norm_cdf(d2)
    else:
        price = strike * math.exp(-rate * t) * _norm_cdf(-d2) - spot * _norm_cdf(-d1)
        delta = _norm_cdf(d1) - 1.0
        theta_annual = -(spot * _norm_pdf(d1) * sigma) / (2.0 * sqrt_t) + rate * strike * math.exp(-rate * t) * _norm_cdf(-d2)

    gamma = _norm_pdf(d1) / (spot * sigma * sqrt_t)
    vega = spot * _norm_pdf(d1) * sqrt_t / 100.0  # per 1% IV change
    theta_daily = theta_annual / 365.0

    return {
        "theoretical_price": round(max(0.0, price), 2),
        "delta": round(delta, 4),
        "gamma": round(gamma, 6),
        "theta": round(theta_daily, 2),
        "vega": round(vega, 2),
        "iv_pct": round(sigma * 100.0, 2),
        "greeks_source": "THEORETICAL_BSM",
        "assumptions": "Black-Scholes-Merton (r=6.5%, dividend=0%, European exercise)",
    }


def implied_volatility_approx(
    market_price: float,
    spot: float,
    strike: float,
    time_to_expiry_years: float,
    option_type: str,
) -> float:
    """Bisection solver for implied volatility from option premium."""
    intrinsic = max(0.0, spot - strike) if option_type.upper() == "CE" else max(0.0, strike - spot)
    if market_price <= intrinsic + 0.05:
        return 0.14
    low, high = 0.05, 1.50
    for _ in range(30):
        mid = 0.5 * (low + high)
        val = black_scholes_greeks(spot, strike, time_to_expiry_years, mid, option_type)["theoretical_price"]
        if val > market_price:
            high = mid
        else:
            low = mid
    return round(0.5 * (low + high), 4)


def get_option_chain(
    db: Session,
    underlying_symbol: str = "NIFTY 50",
    expiry_date: Optional[date] = None,
    strikes_around_atm: int = 8,
    moneyness_filter: str = "ALL",  # ALL | ATM | ITM | OTM
) -> dict[str, Any]:
    u_inst = db.query(Instrument).filter(Instrument.symbol == underlying_symbol, Instrument.instrument_type.in_(["INDEX", "EQ"])).first()
    u_quote = market_data_engine.get_quote(u_inst.trading_symbol if u_inst else underlying_symbol)
    spot = float(u_quote["ltp"]) if u_quote else 24250.0

    q = db.query(Instrument).filter(
        Instrument.underlying_symbol == underlying_symbol,
        Instrument.instrument_type.in_(["CE", "PE"]),
        Instrument.is_active == True,
    )
    all_opts = q.all()
    if not all_opts:
        return {
            "underlying_symbol": underlying_symbol,
            "spot_price": spot,
            "available_expiries": [],
            "selected_expiry": None,
            "atm_strike": None,
            "pcr_oi": None,
            "pcr_volume": None,
            "pcr_methodology": "Total Put OI / Total Call OI across displayed expiry contracts.",
            "rows": [],
            "data_source": "INSTRUMENT_MASTER_AND_HISTORICAL_REPLAY",
            "is_simulated": True,
        }

    expiries = sorted({o.expiry_date for o in all_opts if o.expiry_date is not None})
    selected_expiry = expiry_date if (expiry_date and expiry_date in expiries) else expiries[0]

    expiry_opts = [o for o in all_opts if o.expiry_date == selected_expiry]
    strikes = sorted({float(o.strike_price) for o in expiry_opts if o.strike_price is not None})
    atm_strike = min(strikes, key=lambda s: abs(s - spot)) if strikes else spot
    atm_idx = strikes.index(atm_strike) if atm_strike in strikes else 0

    lo_idx = max(0, atm_idx - strikes_around_atm)
    hi_idx = min(len(strikes), atm_idx + strikes_around_atm + 1)
    display_strikes = strikes[lo_idx:hi_idx]

    today = now_ist().date()
    days_to_exp = max(1, (selected_expiry - today).days)
    t_years = days_to_exp / 365.0

    rows: list[dict] = []
    total_ce_oi = 0
    total_pe_oi = 0
    total_ce_vol = 0
    total_pe_vol = 0

    by_strike_type = {(float(o.strike_price), o.instrument_type): o for o in expiry_opts if o.strike_price is not None}

    for strike in display_strikes:
        is_atm = abs(strike - atm_strike) < 1e-6
        ce_moneyness = "ATM" if is_atm else ("ITM" if strike < spot else "OTM")
        pe_moneyness = "ATM" if is_atm else ("ITM" if strike > spot else "OTM")

        if moneyness_filter == "ATM" and not is_atm:
            continue
        if moneyness_filter == "ITM" and not (ce_moneyness == "ITM" or pe_moneyness == "ITM"):
            continue
        if moneyness_filter == "OTM" and not (ce_moneyness == "OTM" or pe_moneyness == "OTM"):
            continue

        def _build_leg(inst: Optional[Instrument], opt_type: str, m_tag: str) -> Optional[dict]:
            if not inst:
                return None
            quote = market_data_engine.get_quote(inst.trading_symbol) or {}
            ltp = float(quote.get("ltp", max(5.0, abs(spot - strike) + 45.0)))
            iv = implied_volatility_approx(ltp, spot, strike, t_years, opt_type)
            greeks = black_scholes_greeks(spot, strike, t_years, iv, opt_type)
            oi = int(quote.get("open_interest", 0))
            vol = int(quote.get("volume", 0))
            bid = float(quote.get("bid_price", max(0.05, ltp - 0.5)))
            ask = float(quote.get("ask_price", ltp + 0.5))
            breakeven = round(strike + ltp, 2) if opt_type == "CE" else round(strike - ltp, 2)
            return {
                "trading_symbol": inst.trading_symbol,
                "exchange": inst.exchange,
                "option_type": opt_type,
                "moneyness": m_tag,
                "ltp": round(ltp, 2),
                "change": round(float(quote.get("change", 0.0)), 2),
                "change_pct": round(float(quote.get("change_pct", 0.0)), 2),
                "bid_price": bid,
                "ask_price": ask,
                "bid_qty": int(quote.get("bid_qty", inst.lot_size * 5)),
                "ask_qty": int(quote.get("ask_qty", inst.lot_size * 5)),
                "oi": oi,
                "oi_change": int(quote.get("oi_change", 0)),
                "volume": vol,
                "lot_size": inst.lot_size,
                "tick_size": float(inst.tick_size),
                "expiry_date": selected_expiry.isoformat(),
                "breakeven": breakeven,
                **greeks,
            }

        ce_leg = _build_leg(by_strike_type.get((strike, "CE")), "CE", ce_moneyness)
        pe_leg = _build_leg(by_strike_type.get((strike, "PE")), "PE", pe_moneyness)
        if ce_leg:
            total_ce_oi += ce_leg["oi"]
            total_ce_vol += ce_leg["volume"]
        if pe_leg:
            total_pe_oi += pe_leg["oi"]
            total_pe_vol += pe_leg["volume"]

        rows.append({
            "strike_price": strike,
            "is_atm": is_atm,
            "ce": ce_leg,
            "pe": pe_leg,
        })

    pcr_oi = round(total_pe_oi / total_ce_oi, 3) if total_ce_oi > 0 else None
    pcr_vol = round(total_pe_vol / total_ce_vol, 3) if total_ce_vol > 0 else None

    return {
        "underlying_symbol": underlying_symbol,
        "exchange": u_inst.exchange if u_inst else "NSE",
        "spot_price": round(spot, 2),
        "available_expiries": [e.isoformat() for e in expiries],
        "selected_expiry": selected_expiry.isoformat(),
        "days_to_expiry": days_to_exp,
        "atm_strike": atm_strike,
        "total_ce_oi": total_ce_oi,
        "total_pe_oi": total_pe_oi,
        "pcr_oi": pcr_oi,
        "pcr_volume": pcr_vol,
        "pcr_methodology": "PCR (OI) = Sum(Put Open Interest) / Sum(Call Open Interest) across displayed strikes for the selected expiry.",
        "rows": rows,
        "timestamp": now_ist().isoformat(),
        "data_source": "HISTORICAL_REPLAY",
        "is_simulated": True,
    }


def calculate_option_payoff(legs: list[dict], spot_price: float, price_range_pct: float = 0.08) -> dict[str, Any]:
    """
    Compute expiry payoff diagram & breakevens for 1 or multi-leg options positions.
    Each leg: {option_type: CE|PE, side: BUY|SELL, strike: float, premium: float, quantity: int}
    """
    if not legs:
        return {"points": [], "max_profit": 0, "max_loss": 0, "breakevens": []}
    lo = spot_price * (1.0 - price_range_pct)
    hi = spot_price * (1.0 + price_range_pct)
    steps = 41
    step_size = (hi - lo) / (steps - 1)
    points = []
    pnls = []
    for i in range(steps):
        s = round(lo + i * step_size, 2)
        total_pnl = 0.0
        for leg in legs:
            strike = float(leg["strike"])
            prem = float(leg["premium"])
            qty = int(leg["quantity"])
            intrinsic = max(0.0, s - strike) if leg["option_type"].upper() == "CE" else max(0.0, strike - s)
            if leg["side"].upper() == "BUY":
                total_pnl += (intrinsic - prem) * qty
            else:
                total_pnl += (prem - intrinsic) * qty
        points.append({"spot": s, "pnl": round(total_pnl, 2)})
        pnls.append(total_pnl)

    breakevens = []
    for i in range(1, len(points)):
        p0, p1 = points[i - 1], points[i]
        if (p0["pnl"] <= 0 <= p1["pnl"]) or (p0["pnl"] >= 0 >= p1["pnl"]):
            denom = p1["pnl"] - p0["pnl"]
            be = p0["spot"] if abs(denom) < 1e-6 else p0["spot"] + (0 - p0["pnl"]) * (p1["spot"] - p0["spot"]) / denom
            breakevens.append(round(be, 2))

    return {
        "points": points,
        "max_profit": round(max(pnls), 2),
        "max_loss": round(min(pnls), 2),
        "breakevens": sorted(set(breakevens)),
    }


def select_smart_option_contract(
    db: Session,
    underlying_symbol: str,
    option_type: str,  # CE | PE
    moneyness_pref: str = "ATM",  # ATM | ITM | OTM
    strike_distance: int = 0,
    expiry_pref: str = "NEAREST",
    min_premium: float = 10.0,
    max_premium: float = 1500.0,
    min_volume: int = 100,
    min_oi: int = 500,
    max_spread_pct: float = 2.5,
    min_days_to_expiry: int = 0,
) -> dict[str, Any]:
    """
    Selects the best matching option contract from the instrument master & live quotes,
    explicitly documenting why candidates were selected or rejected.
    """
    chain = get_option_chain(db, underlying_symbol=underlying_symbol, strikes_around_atm=12)
    if not chain["rows"]:
        return {"selected": None, "rejected": [], "reason": f"No active option contracts found in instrument master for {underlying_symbol}."}

    today = now_ist().date()
    sel_exp = date.fromisoformat(chain["selected_expiry"])
    days_rem = (sel_exp - today).days
    if days_rem < min_days_to_expiry:
        return {
            "selected": None,
            "rejected": [],
            "reason": f"Nearest expiry {sel_exp} has {days_rem} days remaining, below minimum {min_days_to_expiry} days.",
        }

    spot = chain["spot_price"]
    atm_strike = chain["atm_strike"]
    candidates = []
    rejected = []

    for row in chain["rows"]:
        leg = row["ce"] if option_type.upper() == "CE" else row["pe"]
        if not leg:
            continue
        strike = row["strike_price"]
        reasons = []
        ltp = leg["ltp"]
        if ltp < min_premium or ltp > max_premium:
            reasons.append(f"Premium ₹{ltp} outside [₹{min_premium}, ₹{max_premium}]")
        if leg["volume"] < min_volume:
            reasons.append(f"Volume {leg['volume']} < min {min_volume}")
        if leg["oi"] < min_oi:
            reasons.append(f"OI {leg['oi']} < min {min_oi}")
        spread_pct = ((leg["ask_price"] - leg["bid_price"]) / ltp * 100.0) if ltp > 0 else 999.0
        if spread_pct > max_spread_pct:
            reasons.append(f"Bid-ask spread {spread_pct:.2f}% > max {max_spread_pct}%")

        # Check moneyness preference
        if moneyness_pref == "ATM" and not row["is_atm"]:
            pass  # score by distance
        elif moneyness_pref == "ITM" and leg["moneyness"] != "ITM":
            reasons.append(f"Contract is {leg['moneyness']}, expected ITM")
        elif moneyness_pref == "OTM" and leg["moneyness"] != "OTM":
            reasons.append(f"Contract is {leg['moneyness']}, expected OTM")

        if reasons:
            rejected.append({"trading_symbol": leg["trading_symbol"], "strike": strike, "reasons": reasons})
        else:
            # Score closeness to desired strike step distance
            strikes_sorted = [r["strike_price"] for r in chain["rows"]]
            atm_i = strikes_sorted.index(atm_strike) if atm_strike in strikes_sorted else 0
            cur_i = strikes_sorted.index(strike)
            if moneyness_pref == "ATM":
                target_dist = 0
            elif moneyness_pref == "ITM":
                target_dist = -strike_distance if option_type.upper() == "CE" else strike_distance
            else:
                target_dist = strike_distance if option_type.upper() == "CE" else -strike_distance
            score = abs((cur_i - atm_i) - target_dist)
            candidates.append((score, leg))

    if not candidates:
        return {
            "selected": None,
            "rejected": rejected,
            "reason": "All candidate option contracts were rejected by liquidity, spread, premium, or moneyness filters.",
        }

    candidates.sort(key=lambda x: x[0])
    chosen = candidates[0][1]
    return {
        "selected": chosen,
        "rejected": rejected[:10],
        "reason": f"Selected {chosen['trading_symbol']} (Strike {chosen['moneyness']}, LTP ₹{chosen['ltp']}, OI {chosen['oi']}, Lot {chosen['lot_size']}) matching {moneyness_pref} criteria and liquidity checks.",
    }
