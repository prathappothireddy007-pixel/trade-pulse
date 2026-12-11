from datetime import date, datetime, time, timedelta
from decimal import Decimal
import math

from sqlalchemy.orm import Session

from app.core.market_hours import IST, now_ist
from app.core.security import hash_password
from app.engines.options_engine import black_scholes_greeks
from app.engines.strategy_engine import EDUCATIONAL_TEMPLATES
from app.models.analytics import Alert, BrokerConnection
from app.models.market import Candle, Instrument, MarketTick, Watchlist, WatchlistItem
from app.models.strategy import Strategy, StrategyCondition, StrategyVersion
from app.models.trading import PaperAccount, RiskConfig
from app.models.user import User, UserPreference


def _next_weekday(d: date, target_weekday: int) -> date:
    days_ahead = target_weekday - d.weekday()
    if days_ahead <= 0:
        days_ahead += 7
    return d + timedelta(days=days_ahead)


def _generate_historical_5m_bars(symbol: str, base_price: float, num_bars: int = 220, seed_offset: float = 0.0) -> list[dict]:
    """
    Generates deterministic 5-minute NSE exchange-aligned historical OHLCV bars for replay & backtesting.
    """
    now = now_ist()
    # Anchor back across recent trading days
    trading_days: list[date] = []
    cur_d = now.date()
    while len(trading_days) < 4:
        if cur_d.weekday() < 5:
            trading_days.append(cur_d)
        cur_d -= timedelta(days=1)
    trading_days.reverse()

    slots: list[datetime] = []
    for d in trading_days:
        start_dt = datetime.combine(d, time(9, 15), tzinfo=IST)
        for k in range(75):  # 75 * 5m = 375 mins (09:15 to 15:30)
            bar_dt = start_dt + timedelta(minutes=5 * k)
            if d == now.date() and bar_dt >= now.replace(second=0, microsecond=0):
                break
            slots.append(bar_dt)

    slots = slots[-num_bars:]
    bars: list[dict] = []
    price = base_price * 0.985
    for idx, st in enumerate(slots):
        wave = math.sin(idx * 0.19 + seed_offset) * 0.0022 + math.cos(idx * 0.07 + seed_offset) * 0.0014 + 0.00012
        o = round(price, 2)
        cl = round(max(1.0, o * (1.0 + wave)), 2)
        wick_up = abs(math.sin(idx * 0.43 + seed_offset)) * 0.0015 * o
        wick_dn = abs(math.cos(idx * 0.37 + seed_offset)) * 0.0015 * o
        h = round(max(o, cl) + wick_up, 2)
        l = round(max(1.0, min(o, cl) - wick_dn), 2)
        vol = int(25000 + 18000 * abs(math.sin(idx * 0.31 + seed_offset)))
        bars.append({
            "trading_symbol": symbol,
            "interval": "5m",
            "start_time": st,
            "end_time": st + timedelta(minutes=5),
            "open": Decimal(str(o)),
            "high": Decimal(str(h)),
            "low": Decimal(str(l)),
            "close": Decimal(str(cl)),
            "volume": vol,
            "is_completed": True,
            "source": "HISTORICAL_REPLAY",
        })
        price = cl
    return bars


def seed_database(db: Session) -> None:
    # 1. Default Demo User
    user = db.query(User).filter(User.username == "trader").first()
    if not user:
        user = User(
            username="trader",
            email="trader@tradepulse.local",
            full_name="Rajesh Sharma (Demo Trader)",
            password_hash=hash_password("TradePulse@2026"),
            role="TRADER",
            is_active=True,
            onboarding_completed=False,
        )
        db.add(user)
        db.flush()

        db.add(UserPreference(
            user_id=user.id,
            default_symbol="NIFTY 50",
            default_timeframe="5m",
            default_chart_type="candlestick",
            theme="dark",
            language="en",
            trading_mode="PAPER",
            chart_preferences_json={"indicators": ["EMA_9", "EMA_21", "VWAP"]},
            notification_preferences_json={"browser_enabled": True, "telegram_enabled": False},
        ))
        db.add(PaperAccount(user_id=user.id))
        db.add(RiskConfig(user_id=user.id))
        db.add(BrokerConnection(
            user_id=user.id,
            broker_name="SIMULATED",
            display_name="Simulated Paper Broker",
            client_id="PAPER-001",
            status="CONNECTED",
            is_enabled=True,
            sebi_compliance_verified=True,
            notes="Built-in virtual broker for paper trading. Never routes real orders.",
        ))

    # 2. Authoritative Instrument Master (NSE, BSE, NFO, BFO)
    if db.query(Instrument).count() == 0:
        today = now_ist().date()
        thu1 = _next_weekday(today, 3)  # Thursday weekly expiry
        thu2 = thu1 + timedelta(days=7)
        tue1 = _next_weekday(today, 1)  # Tuesday FINNIFTY/SENSEX expiry
        tue2 = tue1 + timedelta(days=7)

        base_defs = [
            ("NIFTY 50", "NIFTY 50", "NSE", "INDEX", "INDEX", 24320.50, 75, Decimal("0.05"), 50, "Index", 0, True, 0.1),
            ("BANKNIFTY", "NIFTY BANK", "NSE", "INDEX", "INDEX", 52180.25, 30, Decimal("0.05"), 100, "Index", 0, True, 0.7),
            ("FINNIFTY", "NIFTY FIN SERVICE", "NSE", "INDEX", "INDEX", 23840.80, 65, Decimal("0.05"), 50, "Index", 0, True, 1.3),
            ("MIDCPNIFTY", "NIFTY MID SELECT", "NSE", "INDEX", "INDEX", 12640.40, 120, Decimal("0.05"), 25, "Index", 0, True, 1.9),
            ("SENSEX", "BSE SENSEX", "BSE", "INDEX", "INDEX", 80145.60, 20, Decimal("0.05"), 100, "Index", 0, True, 2.4),
            ("BANKEX", "BSE BANKEX", "BSE", "INDEX", "INDEX", 59410.30, 30, Decimal("0.05"), 100, "Index", 0, True, 2.9),
            ("RELIANCE", "Reliance Industries Ltd", "NSE", "EQ", "EQ", 1295.40, 1, Decimal("0.05"), 20, "Energy", 1750000, True, 3.2),
            ("TCS", "Tata Consultancy Services Ltd", "NSE", "EQ", "EQ", 4185.75, 1, Decimal("0.05"), 50, "IT", 1510000, True, 3.7),
            ("HDFCBANK", "HDFC Bank Ltd", "NSE", "EQ", "EQ", 1768.20, 1, Decimal("0.05"), 20, "Banking", 1340000, True, 4.1),
            ("ICICIBANK", "ICICI Bank Ltd", "NSE", "EQ", "EQ", 1312.65, 1, Decimal("0.05"), 20, "Banking", 925000, True, 4.6),
            ("INFY", "Infosys Ltd", "NSE", "EQ", "EQ", 1918.90, 1, Decimal("0.05"), 20, "IT", 795000, True, 5.0),
            ("SBIN", "State Bank of India", "NSE", "EQ", "EQ", 848.35, 1, Decimal("0.05"), 10, "Banking", 756000, True, 5.5),
            ("TATAMOTORS", "Tata Motors Ltd", "NSE", "EQ", "EQ", 812.50, 1, Decimal("0.05"), 10, "Auto", 298000, True, 5.9),
            ("BHARTIARTL", "Bharti Airtel Ltd", "NSE", "EQ", "EQ", 1624.15, 1, Decimal("0.05"), 20, "Telecom", 920000, True, 6.3),
            ("ITC", "ITC Ltd", "BSE", "EQ", "EQ", 476.80, 1, Decimal("0.05"), 5, "FMCG", 596000, True, 6.8),
            ("LT", "Larsen & Toubro Ltd", "BSE", "EQ", "EQ", 3690.45, 1, Decimal("0.05"), 50, "Infrastructure", 507000, True, 7.2),
        ]

        now = now_ist()
        for sym, name, exch, seg, itype, spot, lot, tick, s_int, sector, mcap, fo, offset in base_defs:
            db.add(Instrument(
                symbol=sym,
                trading_symbol=sym,
                name=name,
                exchange=exch,
                segment=seg,
                underlying_symbol=sym,
                instrument_type=itype,
                lot_size=lot,
                tick_size=tick,
                strike_interval=Decimal(str(s_int)),
                sector=sector,
                market_cap_cr=Decimal(str(mcap)) if mcap else None,
                is_fo_eligible=fo,
                is_active=True,
                source="INSTRUMENT_MASTER",
            ))

            # Historical 5m candles
            bars = _generate_historical_5m_bars(sym, spot, num_bars=220, seed_offset=offset)
            for b in bars:
                db.add(Candle(**b))

            last_bar = bars[-1]
            prev_bar = bars[-75] if len(bars) >= 75 else bars[0]
            db.add(MarketTick(
                trading_symbol=sym,
                exchange=exch,
                ltp=last_bar["close"],
                open_price=prev_bar["open"],
                high_price=max(b["high"] for b in bars[-75:]),
                low_price=min(b["low"] for b in bars[-75:]),
                prev_close=prev_bar["open"],
                volume=sum(b["volume"] for b in bars[-75:]),
                open_interest=0,
                oi_change=0,
                bid_price=last_bar["close"] - tick,
                ask_price=last_bar["close"] + tick,
                bid_qty=500,
                ask_qty=500,
                provider="HISTORICAL_REPLAY",
                is_simulated=True,
                timestamp=now,
            ))

        # Generate Option Chains around seeded spot (spot +/- 20 * strike_interval)
        # Skip if option strikes already exist in DB
        existing_opt_count = db.query(Instrument).filter(Instrument.instrument_type.in_(["CE", "PE"])).count()
        if existing_opt_count == 0:
            last_close_by_sym = {
                t.trading_symbol: float(t.ltp)
                for t in db.query(MarketTick).all()
            }
            opt_specs = [
                ("NIFTY 50", "NFO", 24320.50, 75, 50, [thu1, thu2]),
                ("BANKNIFTY", "NFO", 52180.25, 30, 100, [thu1, thu2]),
                ("FINNIFTY", "NFO", 23840.80, 65, 50, [tue1, tue2]),
                ("SENSEX", "BFO", 80145.60, 20, 100, [tue1, tue2]),
            ]
            for sym, exch, default_spot, lot, step, exp_list in opt_specs:
                spot = last_close_by_sym.get(sym, default_spot)
                atm = round(spot / step) * step
                for exp in exp_list:
                    exp_code = exp.strftime("%d%b").upper()
                    t_yrs = max(1, (exp - today).days) / 365.0
                    for m in range(-20, 21):
                        strike = int(atm + m * step)
                        if strike <= 0:
                            continue
                        for opt_type in ("CE", "PE"):
                            tsym = f"{sym.replace(' ', '')}{exp_code}{strike}{opt_type}"
                            db.add(Instrument(
                                symbol=sym,
                                trading_symbol=tsym,
                                name=f"{sym} {exp.isoformat()} {strike} {opt_type}",
                                exchange=exch,
                                segment="OPTIDX",
                                underlying_symbol=sym,
                                instrument_type=opt_type,
                                expiry_date=exp,
                                strike_price=Decimal(str(strike)),
                                lot_size=lot,
                                tick_size=Decimal("0.05"),
                                strike_interval=Decimal(str(step)),
                                is_fo_eligible=True,
                                is_active=True,
                                source="INSTRUMENT_MASTER",
                            ))
                            iv = 0.145 + abs(m) * 0.008
                            bs = black_scholes_greeks(spot, strike, t_yrs, iv, opt_type)
                            prem = max(2.5, bs["theoretical_price"])
                            oi_base = int(max(50000, 1800000 * math.exp(-0.18 * abs(m))))
                            vol_base = int(max(1200, oi_base * 0.45))
                            db.add(MarketTick(
                                trading_symbol=tsym,
                                exchange=exch,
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

        # Default Watchlist
        wl = Watchlist(user_id=user.id, name="Indian Indices & Leaders", is_default=True)
        db.add(wl)
        db.flush()
        for idx_ord, sym in enumerate(["NIFTY 50", "BANKNIFTY", "FINNIFTY", "SENSEX", "RELIANCE", "HDFCBANK", "TCS", "ICICIBANK", "INFY", "SBIN"]):
            db.add(WatchlistItem(watchlist_id=wl.id, trading_symbol=sym, sort_order=idx_ord, is_favorite=(idx_ord < 4)))

    # 3. 15 Educational Strategy Templates (disabled by default!)
    if db.query(Strategy).filter(Strategy.user_id == user.id, Strategy.is_template == True).count() == 0:
        for tpl in EDUCATIONAL_TEMPLATES:
            s = Strategy(
                user_id=user.id,
                name=tpl["name"],
                description=tpl["description"],
                template_key=tpl["template_key"],
                is_template=True,
                is_enabled=False,  # Mandatory: disabled by default!
                exchange="NSE",
                underlying_symbol="NIFTY 50",
                timeframe="5m",
                trade_direction=tpl["trade_direction"],
                active_version=1,
            )
            db.add(s)
            db.flush()
            all_conds = tpl["conditions"] + tpl.get("exit_conditions", [])
            for order_i, cond in enumerate(all_conds):
                db.add(StrategyCondition(
                    strategy_id=s.id,
                    group_type=cond["group_type"],
                    logic_operator=cond["logic_operator"],
                    left_operand_json=cond["left_operand_json"],
                    operator=cond["operator"],
                    right_operand_json=cond["right_operand_json"],
                    sort_order=order_i,
                ))
            db.add(StrategyVersion(
                strategy_id=s.id,
                version_number=1,
                config_json={"name": s.name, "conditions": all_conds},
                change_note="Initial educational template",
            ))

    # Welcome System Alert
    if db.query(Alert).filter(Alert.user_id == user.id).count() == 0:
        db.add(Alert(
            user_id=user.id,
            category="SYSTEM",
            severity="INFO",
            title="TradePulse Pro Initialized in Paper Mode",
            message="Paper trading mode is active with ₹10,00,000 virtual capital using Historical Replay data. Real broker connections remain disabled until configured.",
            execution_mode="PAPER",
        ))

    db.commit()
