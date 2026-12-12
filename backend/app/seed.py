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


EXPANDED_BASE_DEFS = [
    # Major Indian Indices (NSE & BSE)
    ("NIFTY 50", "NIFTY 50 Index", "NSE", "INDEX", "INDEX", 24320.50, 75, Decimal("0.05"), 50, "Index", 0, True, 0.1),
    ("BANKNIFTY", "NIFTY Bank Index", "NSE", "INDEX", "INDEX", 52180.25, 30, Decimal("0.05"), 100, "Index", 0, True, 0.7),
    ("FINNIFTY", "NIFTY Financial Services", "NSE", "INDEX", "INDEX", 23840.80, 65, Decimal("0.05"), 50, "Index", 0, True, 1.3),
    ("MIDCPNIFTY", "NIFTY Midcap Select", "NSE", "INDEX", "INDEX", 12640.40, 120, Decimal("0.05"), 25, "Index", 0, True, 1.9),
    ("SENSEX", "BSE SENSEX 30", "BSE", "INDEX", "INDEX", 80145.60, 20, Decimal("0.05"), 100, "Index", 0, True, 2.4),
    ("BANKEX", "BSE BANKEX", "BSE", "INDEX", "INDEX", 59410.30, 30, Decimal("0.05"), 100, "Index", 0, True, 2.9),
    ("NIFTY IT", "NIFTY IT Index", "NSE", "INDEX", "INDEX", 43250.00, 25, Decimal("0.05"), 100, "Index", 0, False, 3.0),
    ("INDIA VIX", "India Volatility Index", "NSE", "INDEX", "INDEX", 13.85, 1, Decimal("0.05"), 1, "Volatility", 0, False, 3.1),
    # Leading NSE / BSE Companies (NIFTY 50 & Large Caps)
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
    ("AXISBANK", "Axis Bank Ltd", "NSE", "EQ", "EQ", 1165.40, 1, Decimal("0.05"), 20, "Banking", 360000, True, 7.5),
    ("KOTAKBANK", "Kotak Mahindra Bank Ltd", "NSE", "EQ", "EQ", 1792.10, 1, Decimal("0.05"), 20, "Banking", 356000, True, 7.8),
    ("BAJFINANCE", "Bajaj Finance Ltd", "NSE", "EQ", "EQ", 6980.50, 1, Decimal("0.05"), 100, "Finance", 432000, True, 8.1),
    ("BAJAJFINSV", "Bajaj Finserv Ltd", "NSE", "EQ", "EQ", 1645.30, 1, Decimal("0.05"), 20, "Finance", 262000, True, 8.4),
    ("HINDUNILVR", "Hindustan Unilever Ltd", "NSE", "EQ", "EQ", 2418.75, 1, Decimal("0.05"), 20, "FMCG", 568000, True, 8.7),
    ("MARUTI", "Maruti Suzuki India Ltd", "NSE", "EQ", "EQ", 11245.00, 1, Decimal("0.05"), 100, "Auto", 353000, True, 9.0),
    ("M&M", "Mahindra & Mahindra Ltd", "NSE", "EQ", "EQ", 3085.60, 1, Decimal("0.05"), 50, "Auto", 383000, True, 9.3),
    ("SUNPHARMA", "Sun Pharmaceutical Industries Ltd", "NSE", "EQ", "EQ", 1814.25, 1, Decimal("0.05"), 20, "Pharma", 435000, True, 9.6),
    ("CIPLA", "Cipla Ltd", "NSE", "EQ", "EQ", 1492.40, 1, Decimal("0.05"), 20, "Pharma", 120000, True, 9.9),
    ("DRREDDY", "Dr. Reddy's Laboratories Ltd", "NSE", "EQ", "EQ", 1248.80, 1, Decimal("0.05"), 20, "Pharma", 104000, True, 10.2),
    ("WIPRO", "Wipro Ltd", "NSE", "EQ", "EQ", 304.55, 1, Decimal("0.05"), 5, "IT", 318000, True, 10.5),
    ("HCLTECH", "HCL Technologies Ltd", "NSE", "EQ", "EQ", 1912.30, 1, Decimal("0.05"), 20, "IT", 518000, True, 10.8),
    ("TECHM", "Tech Mahindra Ltd", "NSE", "EQ", "EQ", 1742.90, 1, Decimal("0.05"), 20, "IT", 170000, True, 11.1),
    ("TATASTEEL", "Tata Steel Ltd", "NSE", "EQ", "EQ", 148.65, 1, Decimal("0.05"), 2, "Metals", 185000, True, 11.4),
    ("JSWSTEEL", "JSW Steel Ltd", "NSE", "EQ", "EQ", 982.40, 1, Decimal("0.05"), 10, "Metals", 240000, True, 11.7),
    ("HINDALCO", "Hindalco Industries Ltd", "NSE", "EQ", "EQ", 654.20, 1, Decimal("0.05"), 10, "Metals", 147000, True, 12.0),
    ("ADANIENT", "Adani Enterprises Ltd", "NSE", "EQ", "EQ", 2485.15, 1, Decimal("0.05"), 50, "Diversified", 286000, True, 12.3),
    ("ADANIPORTS", "Adani Ports & SEZ Ltd", "NSE", "EQ", "EQ", 1236.70, 1, Decimal("0.05"), 20, "Infrastructure", 267000, True, 12.6),
    ("NTPC", "NTPC Ltd", "NSE", "EQ", "EQ", 358.90, 1, Decimal("0.05"), 5, "Power", 348000, True, 12.9),
    ("POWERGRID", "Power Grid Corporation of India", "NSE", "EQ", "EQ", 324.45, 1, Decimal("0.05"), 5, "Power", 301000, True, 13.2),
    ("ONGC", "Oil & Natural Gas Corporation", "NSE", "EQ", "EQ", 256.30, 1, Decimal("0.05"), 5, "Energy", 322000, True, 13.5),
    ("COALINDIA", "Coal India Ltd", "NSE", "EQ", "EQ", 418.75, 1, Decimal("0.05"), 5, "Metals", 258000, True, 13.8),
    ("ULTRACEMCO", "UltraTech Cement Ltd", "NSE", "EQ", "EQ", 11640.00, 1, Decimal("0.05"), 100, "Cement", 336000, True, 14.1),
    ("ASIANPAINT", "Asian Paints Ltd", "NSE", "EQ", "EQ", 2435.80, 1, Decimal("0.05"), 20, "Consumer", 233000, True, 14.4),
    ("TITAN", "Titan Company Ltd", "NSE", "EQ", "EQ", 3465.25, 1, Decimal("0.05"), 50, "Consumer", 307000, True, 14.7),
    ("NESTLEIND", "Nestle India Ltd", "NSE", "EQ", "EQ", 2265.40, 1, Decimal("0.05"), 20, "FMCG", 218000, True, 15.0),
    ("BRITANNIA", "Britannia Industries Ltd", "NSE", "EQ", "EQ", 4892.10, 1, Decimal("0.05"), 50, "FMCG", 118000, True, 15.3),
    ("INDUSINDBK", "IndusInd Bank Ltd", "NSE", "EQ", "EQ", 994.30, 1, Decimal("0.05"), 10, "Banking", 77000, True, 15.6),
    ("TRENT", "Trent Ltd", "NSE", "EQ", "EQ", 6890.40, 1, Decimal("0.05"), 100, "Retail", 245000, True, 15.9),
    ("BEL", "Bharat Electronics Ltd", "NSE", "EQ", "EQ", 312.60, 1, Decimal("0.05"), 5, "Defence", 228000, True, 16.2),
    ("HAL", "Hindustan Aeronautics Ltd", "NSE", "EQ", "EQ", 4465.00, 1, Decimal("0.05"), 50, "Defence", 298000, True, 16.5),
    ("ZOMATO", "Eternal Ltd (Zomato)", "NSE", "EQ", "EQ", 288.45, 1, Decimal("0.05"), 5, "Tech", 278000, True, 16.8),
    ("JIOFIN", "Jio Financial Services Ltd", "NSE", "EQ", "EQ", 328.90, 1, Decimal("0.05"), 5, "Finance", 209000, True, 17.1),
    ("BAJAJ-AUTO", "Bajaj Auto Ltd", "NSE", "EQ", "EQ", 9045.00, 1, Decimal("0.05"), 100, "Auto", 252000, True, 17.4),
    ("EICHERMOT", "Eicher Motors Ltd", "NSE", "EQ", "EQ", 4915.20, 1, Decimal("0.05"), 50, "Auto", 134000, True, 17.7),
    ("HEROMOTOCO", "Hero MotoCorp Ltd", "NSE", "EQ", "EQ", 4580.60, 1, Decimal("0.05"), 50, "Auto", 91000, True, 18.0),
    ("GRASIM", "Grasim Industries Ltd", "NSE", "EQ", "EQ", 2645.10, 1, Decimal("0.05"), 20, "Cement", 174000, True, 18.3),
    ("BPCL", "Bharat Petroleum Corp Ltd", "NSE", "EQ", "EQ", 298.40, 1, Decimal("0.05"), 5, "Energy", 129000, True, 18.6),
    ("IOC", "Indian Oil Corporation Ltd", "NSE", "EQ", "EQ", 142.35, 1, Decimal("0.05"), 2, "Energy", 201000, True, 18.9),
    ("PFC", "Power Finance Corporation", "NSE", "EQ", "EQ", 478.90, 1, Decimal("0.05"), 5, "Finance", 158000, True, 19.2),
    ("RECLTD", "REC Ltd", "NSE", "EQ", "EQ", 538.45, 1, Decimal("0.05"), 10, "Finance", 141000, True, 19.5),
    ("IRCTC", "Indian Railway Catering & Tourism", "NSE", "EQ", "EQ", 815.60, 1, Decimal("0.05"), 10, "Travel", 65000, True, 19.8),
    ("DLF", "DLF Ltd", "NSE", "EQ", "EQ", 864.20, 1, Decimal("0.05"), 10, "Realty", 214000, True, 20.1),
    ("SIEMENS", "Siemens Ltd", "BSE", "EQ", "EQ", 7480.00, 1, Decimal("0.05"), 100, "Capital Goods", 266000, True, 20.4),
    ("ABB", "ABB India Ltd", "BSE", "EQ", "EQ", 7190.50, 1, Decimal("0.05"), 100, "Capital Goods", 152000, True, 20.7),
]

DEFAULT_WATCHLIST_SYMBOLS = [
    "NIFTY 50", "BANKNIFTY", "FINNIFTY", "SENSEX",
    "RELIANCE", "HDFCBANK", "ICICIBANK", "INFY", "TCS", "SBIN",
    "TATAMOTORS", "BHARTIARTL", "ITC", "LT", "BAJFINANCE",
]


def ensure_expanded_instruments(db: Session) -> int:
    """Idempotently ensure all 60+ Indian indices & companies exist in Instrument Master + initial bars/ticks."""
    existing_syms = {
        r[0]
        for r in db.query(Instrument.trading_symbol).filter(Instrument.instrument_type.in_(["INDEX", "EQ"])).all()
    }
    missing = [d for d in EXPANDED_BASE_DEFS if d[0] not in existing_syms]
    if not missing:
        return 0

    now = now_ist()
    for sym, name, exch, seg, itype, spot, lot, tick, s_int, sector, mcap, fo, offset in missing:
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
    db.flush()
    return len(missing)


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
    ensure_expanded_instruments(db)
    today = now_ist().date()
    thu1 = _next_weekday(today, 3)  # Thursday weekly expiry
    thu2 = thu1 + timedelta(days=7)
    tue1 = _next_weekday(today, 1)  # Tuesday FINNIFTY/SENSEX expiry
    tue2 = tue1 + timedelta(days=7)

    # Generate Option Chains around seeded spot (spot +/- 20 * strike_interval) if not yet seeded
    existing_opt_count = db.query(Instrument).filter(Instrument.instrument_type.in_(["CE", "PE"])).count()
    if existing_opt_count == 0:
        now = now_ist()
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

    # Default Watchlist for default user
    if db.query(Watchlist).filter(Watchlist.user_id == user.id).count() == 0:
        wl = Watchlist(user_id=user.id, name="Indian Indices & Leaders", is_default=True)
        db.add(wl)
        db.flush()
        for idx_ord, sym in enumerate(DEFAULT_WATCHLIST_SYMBOLS):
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

    # Optional env-configured Administrator account (never hardcoded)
    from app.core.config import get_settings
    cfg = get_settings()
    if cfg.ADMIN_USERNAME and cfg.ADMIN_PASSWORD and len(cfg.ADMIN_PASSWORD) >= 8:
        admin_uname = cfg.ADMIN_USERNAME.strip().lower()
        admin_email = (cfg.ADMIN_EMAIL or f"{admin_uname}@tradepulse.local").strip().lower()
        existing_admin = db.query(User).filter(User.username == admin_uname).first()
        if not existing_admin:
            admin_user = User(
                username=admin_uname,
                email=admin_email,
                full_name="Platform Administrator",
                password_hash=hash_password(cfg.ADMIN_PASSWORD),
                role="ADMIN",
                is_active=True,
                is_demo=False,
                onboarding_completed=True,
            )
            db.add(admin_user)
            db.flush()
            from app.api.auth import _provision_user_workspace
            _provision_user_workspace(db, admin_user, is_demo=False)
        elif existing_admin.role != "ADMIN":
            existing_admin.role = "ADMIN"

    db.commit()
