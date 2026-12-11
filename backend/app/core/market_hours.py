from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Optional
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")

# Official NSE/BSE holidays (configurable/extensible)
NSE_HOLIDAYS: dict[date, str] = {
    date(2025, 1, 26): "Republic Day",
    date(2025, 2, 26): "Mahashivratri",
    date(2025, 3, 14): "Holi",
    date(2025, 3, 31): "Id-Ul-Fitr (Ramzan Eid)",
    date(2025, 4, 10): "Shri Mahavir Jayanti",
    date(2025, 4, 14): "Dr. Baba Saheb Ambedkar Jayanti",
    date(2025, 4, 18): "Good Friday",
    date(2025, 5, 1): "Maharashtra Day",
    date(2025, 8, 15): "Independence Day",
    date(2025, 8, 27): "Ganesh Chaturthi",
    date(2025, 10, 2): "Mahatma Gandhi Jayanti / Dussehra",
    date(2025, 10, 21): "Diwali Laxmi Pujan",
    date(2025, 10, 22): "Diwali Balipratipada",
    date(2025, 11, 5): "Prakash Gurpurb Sri Guru Nanak Dev",
    date(2025, 12, 25): "Christmas",
    date(2026, 1, 26): "Republic Day",
    date(2026, 3, 3): "Holi",
    date(2026, 3, 20): "Id-Ul-Fitr (Ramzan Eid)",
    date(2026, 3, 26): "Shri Ram Navami",
    date(2026, 3, 31): "Shri Mahavir Jayanti",
    date(2026, 4, 3): "Good Friday",
    date(2026, 4, 14): "Dr. Baba Saheb Ambedkar Jayanti",
    date(2026, 5, 1): "Maharashtra Day",
    date(2026, 5, 27): "Bakri Id",
    date(2026, 6, 26): "Muharram",
    date(2026, 9, 14): "Ganesh Chaturthi",
    date(2026, 10, 2): "Mahatma Gandhi Jayanti",
    date(2026, 10, 20): "Dussehra",
    date(2026, 11, 8): "Diwali Laxmi Pujan",
    date(2026, 11, 10): "Diwali Balipratipada",
    date(2026, 11, 24): "Gurunanak Jayanti",
    date(2026, 12, 25): "Christmas",
}

# Special trading sessions (e.g. Muhurat Trading or Weekend Budget Session)
SPECIAL_SESSIONS: dict[date, tuple[time, time, str]] = {
    date(2025, 2, 1): (time(9, 15), time(15, 30), "Union Budget Special Session"),
    date(2025, 10, 21): (time(18, 0), time(19, 0), "Diwali Muhurat Trading"),
    date(2026, 11, 8): (time(18, 0), time(19, 0), "Diwali Muhurat Trading"),
}

PRE_OPEN_START = time(9, 0)
PRE_OPEN_END = time(9, 15)
MARKET_OPEN = time(9, 15)
MARKET_CLOSE = time(15, 30)
POST_CLOSE_END = time(16, 0)


@dataclass(frozen=True)
class MarketSessionInfo:
    ist_now: str
    ist_date: str
    ist_time: str
    status: str  # OPEN | PRE_OPEN | POST_CLOSE | CLOSED | HOLIDAY | SPECIAL_OPEN
    session_name: str
    is_open_for_trading: bool
    is_holiday: bool
    holiday_name: Optional[str]
    next_open_ist: str
    is_trading_day: bool


def now_ist() -> datetime:
    return datetime.now(IST)


def to_ist(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=IST)
    return dt.astimezone(IST)


def is_trading_day(d: date) -> bool:
    if d in SPECIAL_SESSIONS:
        return True
    if d.weekday() >= 5:  # Saturday=5, Sunday=6
        return False
    if d in NSE_HOLIDAYS:
        return False
    return True


def next_trading_open(from_dt: Optional[datetime] = None) -> datetime:
    cur = to_ist(from_dt or now_ist())
    d = cur.date()
    if is_trading_day(d):
        start_t = SPECIAL_SESSIONS[d][0] if d in SPECIAL_SESSIONS else MARKET_OPEN
        if cur.time() < start_t:
            return datetime.combine(d, start_t, tzinfo=IST)
    d = d + timedelta(days=1)
    while not is_trading_day(d):
        d += timedelta(days=1)
    start_t = SPECIAL_SESSIONS[d][0] if d in SPECIAL_SESSIONS else MARKET_OPEN
    return datetime.combine(d, start_t, tzinfo=IST)


def get_market_status(dt: Optional[datetime] = None) -> MarketSessionInfo:
    cur = to_ist(dt or now_ist())
    d = cur.date()
    t = cur.time()
    holiday_name = NSE_HOLIDAYS.get(d)

    if d in SPECIAL_SESSIONS:
        sp_start, sp_end, sp_name = SPECIAL_SESSIONS[d]
        if sp_start <= t < sp_end:
            return MarketSessionInfo(
                ist_now=cur.isoformat(),
                ist_date=d.strftime("%Y-%m-%d"),
                ist_time=cur.strftime("%H:%M:%S IST"),
                status="SPECIAL_OPEN",
                session_name=sp_name,
                is_open_for_trading=True,
                is_holiday=bool(holiday_name),
                holiday_name=holiday_name,
                next_open_ist=cur.isoformat(),
                is_trading_day=True,
            )

    if d in NSE_HOLIDAYS:
        nxt = next_trading_open(cur)
        return MarketSessionInfo(
            ist_now=cur.isoformat(),
            ist_date=d.strftime("%Y-%m-%d"),
            ist_time=cur.strftime("%H:%M:%S IST"),
            status="HOLIDAY",
            session_name=f"Exchange Holiday: {holiday_name}",
            is_open_for_trading=False,
            is_holiday=True,
            holiday_name=holiday_name,
            next_open_ist=nxt.isoformat(),
            is_trading_day=False,
        )

    if d.weekday() >= 5:
        nxt = next_trading_open(cur)
        return MarketSessionInfo(
            ist_now=cur.isoformat(),
            ist_date=d.strftime("%Y-%m-%d"),
            ist_time=cur.strftime("%H:%M:%S IST"),
            status="CLOSED",
            session_name="Weekend Market Closed",
            is_open_for_trading=False,
            is_holiday=False,
            holiday_name=None,
            next_open_ist=nxt.isoformat(),
            is_trading_day=False,
        )

    if PRE_OPEN_START <= t < PRE_OPEN_END:
        return MarketSessionInfo(
            ist_now=cur.isoformat(),
            ist_date=d.strftime("%Y-%m-%d"),
            ist_time=cur.strftime("%H:%M:%S IST"),
            status="PRE_OPEN",
            session_name="Pre-Open Session (09:00–09:15 IST)",
            is_open_for_trading=False,
            is_holiday=False,
            holiday_name=None,
            next_open_ist=datetime.combine(d, MARKET_OPEN, tzinfo=IST).isoformat(),
            is_trading_day=True,
        )

    if MARKET_OPEN <= t < MARKET_CLOSE:
        return MarketSessionInfo(
            ist_now=cur.isoformat(),
            ist_date=d.strftime("%Y-%m-%d"),
            ist_time=cur.strftime("%H:%M:%S IST"),
            status="OPEN",
            session_name="Regular Market Session (09:15–15:30 IST)",
            is_open_for_trading=True,
            is_holiday=False,
            holiday_name=None,
            next_open_ist=cur.isoformat(),
            is_trading_day=True,
        )

    if MARKET_CLOSE <= t < POST_CLOSE_END:
        nxt = next_trading_open(cur)
        return MarketSessionInfo(
            ist_now=cur.isoformat(),
            ist_date=d.strftime("%Y-%m-%d"),
            ist_time=cur.strftime("%H:%M:%S IST"),
            status="POST_CLOSE",
            session_name="Post-Close Session",
            is_open_for_trading=False,
            is_holiday=False,
            holiday_name=None,
            next_open_ist=nxt.isoformat(),
            is_trading_day=True,
        )

    nxt = next_trading_open(cur)
    return MarketSessionInfo(
        ist_now=cur.isoformat(),
        ist_date=d.strftime("%Y-%m-%d"),
        ist_time=cur.strftime("%H:%M:%S IST"),
        status="CLOSED",
        session_name="Market Closed",
        is_open_for_trading=False,
        is_holiday=False,
        holiday_name=None,
        next_open_ist=nxt.isoformat(),
        is_trading_day=True,
    )


INTERVAL_MINUTES_MAP: dict[str, int] = {
    "1m": 1,
    "3m": 3,
    "5m": 5,
    "10m": 10,
    "15m": 15,
    "30m": 30,
    "1h": 60,
    "4h": 240,
    "1d": 1440,
    "1w": 10080,
    "1M": 43200,
}


def align_candle_window(dt: datetime, interval: str = "5m") -> tuple[datetime, datetime]:
    """
    Align a timestamp to the Indian exchange session (09:15 IST anchor) for intraday intervals.
    For 5m: 09:15-09:20, 09:20-09:25, ..., 15:25-15:30.
    """
    ist_dt = to_ist(dt).replace(second=0, microsecond=0)
    if interval == "1d":
        start = ist_dt.replace(hour=9, minute=15)
        end = ist_dt.replace(hour=15, minute=30)
        return start, end
    if interval == "1w":
        monday = ist_dt.date() - timedelta(days=ist_dt.weekday())
        start = datetime.combine(monday, time(9, 15), tzinfo=IST)
        end = start + timedelta(days=4, hours=6, minutes=15)
        return start, end
    if interval == "1M":
        first = ist_dt.date().replace(day=1)
        start = datetime.combine(first, time(9, 15), tzinfo=IST)
        next_month = (first.replace(day=28) + timedelta(days=4)).replace(day=1)
        end = datetime.combine(next_month - timedelta(days=1), time(15, 30), tzinfo=IST)
        return start, end

    mins = INTERVAL_MINUTES_MAP.get(interval, 5)
    session_anchor = ist_dt.replace(hour=9, minute=15, second=0, microsecond=0)
    if ist_dt < session_anchor:
        # Before 09:15, align to midnight grid
        total_mins = ist_dt.hour * 60 + ist_dt.minute
        bucket = (total_mins // mins) * mins
        start = ist_dt.replace(hour=bucket // 60, minute=bucket % 60)
        return start, start + timedelta(minutes=mins)

    elapsed_mins = int((ist_dt - session_anchor).total_seconds() // 60)
    bucket_idx = elapsed_mins // mins
    start = session_anchor + timedelta(minutes=bucket_idx * mins)
    end = start + timedelta(minutes=mins)
    session_close = ist_dt.replace(hour=15, minute=30, second=0, microsecond=0)
    if start < session_close < end:
        end = session_close
    return start, end
