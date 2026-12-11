from datetime import date, datetime, timedelta
from decimal import Decimal
import math
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.core.market_hours import now_ist
from app.engines.market_data import market_data_engine
from app.models.market import Instrument, MarketTick
from app.models.trading import Order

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
    t = max(time_to_expiry_years, 1.0 / (365.0 * 24.0))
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
    vega = spot * _norm_pdf(d1) * sqrt_t / 100.0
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
    moneyness_filter: str = "ALL",
) -> dict[str, Any]:
    u_inst = db.query(Instrument).filter(Instrument.symbol == underlying_symbol, Instrument.instrument_type.in_(["INDEX", "EQ"])).first()
    u_quote = market_data_engine.get_quote(u_inst.trading_symbol if u_inst else underlying_symbol)
    spot = float(u_quote["ltp"]) if u_quote else 24250.0
    strike_interval = float(u_inst.strike_interval) if (u_inst and u_inst.strike_interval) else 50.0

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
            "strikes_are_stale": False,
            "note": None,
            "pcr_oi": None,
            "pcr_volume": None,
            "pcr_methodology": "Total Put OI / Total Call OI across displayed expiry contracts.",
            "rows": [],
            "data_source": "INSTRUMENT_MASTER_AND_HISTORICAL_REPLAY",
            "is_simulated": True,
        }

    today = now_ist().date()
    expiries = sorted({o.expiry_date for o in all_opts if o.expiry_date is not None and o.expiry_date >= today})
    if not expiries:
        expiries = sorted({o.expiry_date for o in all_opts if o.expiry_date is not None})
    selected_expiry = expiry_date if (expiry_date and expiry_date in expiries) else expiries[0]

    expiry_opts = [o for o in all_opts if o.expiry_date == selected_expiry]
    strikes = sorted({float(o.strike_price) for o in expiry_opts if o.strike_price is not None})
    atm_strike = min(strikes, key=lambda s: abs(s - spot)) if strikes else spot
    atm_idx = strikes.index(atm_strike) if atm_strike in strikes else 0

    strikes_are_stale = abs(atm_strike - spot) > (1.5 * strike_interval)
    stale_note = (
        f"Displayed strikes are centered at {atm_strike:,.0f}, which is more than 1.5 strike intervals away from spot ₹{spot:,.2f}. Click 'Refresh strikes' to center the chain on live spot."
        if strikes_are_stale
        else None
    )

    lo_idx = max(0, atm_idx - strikes_around_atm)
    hi_idx = min(len(strikes), atm_idx + strikes_around_atm + 1)
    display_strikes = strikes[lo_idx:hi_idx]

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
        "strike_interval": strike_interval,
        "available_expiries": [e.isoformat() for e in expiries],
        "selected_expiry": selected_expiry.isoformat(),
        "days_to_expiry": days_to_exp,
        "atm_strike": atm_strike,
        "strikes_are_stale": strikes_are_stale,
        "note": stale_note,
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


def refresh_option_strikes(db: Session, underlying_symbol: str) -> dict[str, Any]:
    """
    Rebuild active option strikes around the current live spot (spot +/- 20 * strike_interval).
    Never deletes option instruments that have orders; sets is_active = False instead.
    """
    u_inst = db.query(Instrument).filter(Instrument.symbol == underlying_symbol, Instrument.instrument_type.in_(["INDEX", "EQ"])).first()
    if not u_inst:
        raise ValueError(f"Unknown underlying symbol: {underlying_symbol}")

    u_quote = market_data_engine.get_quote(u_inst.trading_symbol)
    spot = float(u_quote["ltp"]) if u_quote else 24250.0
    step = float(u_inst.strike_interval or 50.0)
    lot = u_inst.lot_size or 75
    opt_exch = "BFO" if u_inst.exchange == "BSE" else "NFO"

    today = now_ist().date()
    existing_opts = db.query(Instrument).filter(
        Instrument.underlying_symbol == underlying_symbol,
        Instrument.instrument_type.in_(["CE", "PE"]),
    ).all()
    expiries = sorted({o.expiry_date for o in existing_opts if o.expiry_date and o.expiry_date >= today})
    if not expiries:
        # Default next 2 weekly expiries
        target_wd = 1 if underlying_symbol in ("FINNIFTY", "SENSEX") else 3
        days_ahead = (target_wd - today.weekday()) % 7 or 7
        exp1 = today + timedelta(days=days_ahead)
        expiries = [exp1, exp1 + timedelta(days=7)]

    # Mark existing option instruments inactive (never delete instruments with orders)
    ordered_syms = {
        row[0]
        for row in db.query(Order.trading_symbol).distinct().all()
    }
    for opt in existing_opts:
        opt.is_active = False

    atm = round(spot / step) * step
    desired_strikes = [int(atm + m * step) for m in range(-20, 21) if (atm + m * step) > 0]
    now = now_ist()
    activated_count = 0

    by_key = {(o.expiry_date, int(o.strike_price or 0), o.instrument_type): o for o in existing_opts}

    for exp in expiries[:2]:
        exp_code = exp.strftime("%d%b").upper()
        t_yrs = max(1, (exp - today).days) / 365.0
        for m_idx, strike in enumerate(desired_strikes):
            m = m_idx - 20
            for opt_type in ("CE", "PE"):
                tsym = f"{underlying_symbol.replace(' ', '')}{exp_code}{strike}{opt_type}"
                existing = by_key.get((exp, strike, opt_type))
                if existing:
                    existing.is_active = True
                    inst_obj = existing
                else:
                    inst_obj = Instrument(
                        symbol=underlying_symbol,
                        trading_symbol=tsym,
                        name=f"{underlying_symbol} {exp.isoformat()} {strike} {opt_type}",
                        exchange=opt_exch,
                        segment="OPTIDX",
                        underlying_symbol=underlying_symbol,
                        instrument_type=opt_type,
                        expiry_date=exp,
                        strike_price=Decimal(str(strike)),
                        lot_size=lot,
                        tick_size=Decimal("0.05"),
                        strike_interval=Decimal(str(step)),
                        is_fo_eligible=True,
                        is_active=True,
                        source="INSTRUMENT_MASTER",
                    )
                    db.add(inst_obj)
                    db.flush()

                iv = 0.145 + abs(m) * 0.008
                bs = black_scholes_greeks(spot, strike, t_yrs, iv, opt_type)
                prem = max(2.5, bs["theoretical_price"])
                oi_base = int(max(50000, 1800000 * math.exp(-0.18 * abs(m))))
                vol_base = int(max(1200, oi_base * 0.45))

                has_tick = db.query(MarketTick).filter(MarketTick.trading_symbol == inst_obj.trading_symbol).first()
                if not has_tick:
                    db.add(MarketTick(
                        trading_symbol=inst_obj.trading_symbol,
                        exchange=opt_exch,
                        ltp=Decimal(str(round(prem, 2))),
                        open_price=Decimal(str(round(prem * 0.96, 2))),
                        high_price=Decimal(str(round(prem * 1.08, 2))),
                        low_price=Decimal(str(round(prem * 0.91, 2))),
                        prev_close=Decimal(str(round(prem * 0.95, 2))),
                        volume=vol_base,
                        open_interest=oi_base,
                        oi_change=int(oi_base * 0.08 * (1 if m % 2 == 0 else -0.4)),
                        bid_price=Decimal(str(max(0.05, round(prem - 0.15, 2)))),
                        ask_price=Decimal(str(round(prem + 0.15, 2))),
                        bid_qty=lot * 12,
                        ask_qty=lot * 12,
                        provider="HISTORICAL_REPLAY",
                        is_simulated=True,
                        timestamp=now,
                    ))
                activated_count += 1

    db.commit()
    # Populate quotes for newly created/activated options without overwriting live in-memory underlying quotes
    for opt_sym in [f"{underlying_symbol.replace(' ', '')}{exp.strftime('%d%b').upper()}{s}{ot}" for exp in expiries[:2] for s in desired_strikes for ot in ("CE", "PE")]:
        if opt_sym not in market_data_engine._latest_quotes:
            tick = db.query(MarketTick).filter(MarketTick.trading_symbol == opt_sym).order_by(MarketTick.timestamp.desc()).first()
            inst_row = db.query(Instrument).filter(Instrument.trading_symbol == opt_sym).first()
            if tick and inst_row:
                ltp_v = float(tick.ltp)
                prev_v = float(tick.prev_close)
                chg = ltp_v - prev_v
                pct = (chg / prev_v * 100.0) if prev_v else 0.0
                market_data_engine._latest_quotes[opt_sym] = {
                    "trading_symbol": inst_row.trading_symbol,
                    "symbol": inst_row.symbol,
                    "name": inst_row.name,
                    "exchange": inst_row.exchange,
                    "segment": inst_row.segment,
                    "instrument_type": inst_row.instrument_type,
                    "ltp": round(ltp_v, 2),
                    "change": round(chg, 2),
                    "change_pct": round(pct, 2),
                    "open": float(tick.open_price),
                    "high": float(tick.high_price),
                    "low": float(tick.low_price),
                    "prev_close": prev_v,
                    "volume": tick.volume,
                    "open_interest": tick.open_interest,
                    "oi_change": tick.oi_change,
                    "bid_price": float(tick.bid_price or round(ltp_v * 0.9995, 2)),
                    "ask_price": float(tick.ask_price or round(ltp_v * 1.0005, 2)),
                    "bid_qty": tick.bid_qty or inst_row.lot_size * 5,
                    "ask_qty": tick.ask_qty or inst_row.lot_size * 5,
                    "trend": "SIDEWAYS",
                    "timestamp": now.isoformat(),
                    "provider": "HISTORICAL_REPLAY",
                    "is_simulated": True,
                    "freshness": "FRESH",
                    "session_frozen": not market_data_engine.is_replay_active(),
                }
    return {
        "underlying_symbol": underlying_symbol,
        "spot_price": round(spot, 2),
        "atm_strike": atm,
        "activated_contracts": activated_count,
        "preserved_ordered_contracts": len(ordered_syms),
    }


def calculate_option_payoff(legs: list[dict], spot_price: float, price_range_pct: float = 0.08) -> dict[str, Any]:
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
    option_type: str,
    moneyness_pref: str = "ATM",
    strike_distance: int = 0,
    expiry_pref: str = "NEAREST",
    min_premium: float = 10.0,
    max_premium: float = 1500.0,
    min_volume: int = 100,
    min_oi: int = 500,
    max_spread_pct: float = 2.5,
    min_days_to_expiry: int = 0,
) -> dict[str, Any]:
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

        if moneyness_pref == "ATM" and not row["is_atm"]:
            pass
        elif moneyness_pref == "ITM" and leg["moneyness"] != "ITM":
            reasons.append(f"Contract is {leg['moneyness']}, expected ITM")
        elif moneyness_pref == "OTM" and leg["moneyness"] != "OTM":
            reasons.append(f"Contract is {leg['moneyness']}, expected OTM")

        if reasons:
            rejected.append({"trading_symbol": leg["trading_symbol"], "strike": strike, "reasons": reasons})
        else:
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
