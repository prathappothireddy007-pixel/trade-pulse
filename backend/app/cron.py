from typing import Any

from app.core.config import get_settings
from app.core.database import SessionLocal, ensure_ready
from app.core.market_hours import get_market_status, now_ist
from app.models.analytics import SystemEvent
from app.workers.trading_worker import trading_worker


async def run_tick() -> dict[str, Any]:
    """
    Executes exactly one backend trading cycle (optional live quote sync, replay tick,
    position SL/Target monitor, price alert check, and completed-candle strategy evaluation).
    """
    ensure_ready()
    if get_settings().ENVIRONMENT != "test" and get_market_status().is_open_for_trading:
        from app.engines.live_feed import collect_live_market_data

        sync_db = SessionLocal()
        try:
            await collect_live_market_data(sync_db)
        except Exception:
            sync_db.rollback()
        finally:
            sync_db.close()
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
