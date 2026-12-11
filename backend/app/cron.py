from typing import Any

from app.core.database import SessionLocal, ensure_ready
from app.core.market_hours import now_ist
from app.models.analytics import SystemEvent
from app.workers.trading_worker import trading_worker


async def run_tick() -> dict[str, Any]:
    """
    Executes exactly one backend trading cycle (replay tick, position SL/Target monitor,
    price alert check, and completed-candle strategy evaluation) for Vercel Cron or CLI.
    """
    ensure_ready()
    await trading_worker.run_single_cycle()

    db = SessionLocal()
    try:
        ev = SystemEvent(
            service_name="cron_tick",
            status="HEALTHY",
            message="Scheduled trading cycle completed",
            details_json={"cycle": trading_worker.cycle_count},
        )
        db.add(ev)
        db.commit()
    finally:
        db.close()

    return {
        "ok": True,
        "timestamp_ist": now_ist().isoformat(),
        "cycle_count": trading_worker.cycle_count,
        "last_error": trading_worker.last_error,
    }
