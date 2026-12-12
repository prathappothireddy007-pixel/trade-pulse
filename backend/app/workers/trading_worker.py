import asyncio
from datetime import datetime
from decimal import Decimal
import logging
from typing import Optional

logger = logging.getLogger("tradepulse.worker")

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.market_hours import now_ist
from app.core.redis_bus import bus
from app.engines.market_data import market_data_engine
from app.engines.notification_engine import notification_engine
from app.engines.options_engine import select_smart_option_contract
from app.engines.order_engine import order_engine
from app.engines.strategy_engine import evaluate_strategy_on_candles
from app.models.analytics import PriceAlertRule
from app.models.market import Instrument
from app.models.strategy import Strategy, TradingSignal
from app.models.user import User, UserPreference

settings = get_settings()


class BackgroundTradingWorker:
    """
    Runs independently on the backend (does not rely on browser tabs staying open).
    Pipeline per tick cycle:
    1. Advance/receive market data & aggregate 5m candles
    2. Broadcast quotes & forming/closed 5m candles over WebSocket bus
    3. Monitor open positions (MTM, trailing SL, SL/Target exits)
    4. Evaluate price alerts
    5. When a 5m candle completes, evaluate enabled strategies once per completed candle,
       select option contract via Smart Contract Selector, run RiskEngine, and submit order.
    """

    def __init__(self) -> None:
        self._running = False
        self._task: Optional[asyncio.Task] = None
        self.last_heartbeat: Optional[datetime] = None
        self.cycle_count: int = 0
        self.last_error: Optional[str] = None
        self._evaluated_candle_keys: set[tuple[int, str, str]] = set()

    def start(self) -> None:
        if self._running:
            return
        self._running = True
        self._task = asyncio.create_task(self._run_loop())

    async def stop(self) -> None:
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass

    def status_snapshot(self) -> dict:
        return {
            "running": self._running,
            "cycle_count": self.cycle_count,
            "last_heartbeat": self.last_heartbeat.isoformat() if self.last_heartbeat else None,
            "last_error": self.last_error,
            "feed_interrupted": market_data_engine.is_interrupted(),
            "bus_backend": bus.backend_name,
        }

    async def _run_loop(self) -> None:
        while self._running:
            try:
                await self.run_single_cycle()
                self.last_error = None
            except Exception as exc:
                self.last_error = str(exc)
            await asyncio.sleep(settings.REPLAY_TICK_INTERVAL_SECONDS)

    async def run_single_cycle(self) -> None:
        self.cycle_count += 1
        self.last_heartbeat = now_ist()
        db = SessionLocal()
        try:
            updates = market_data_engine.step_replay_ticks(db)
            if updates:
                quotes_payload = [u[0] for u in updates[:30]]
                await bus.publish("market", {"type": "QUOTES_BATCH", "data": quotes_payload})

                for quote, closed_bar in updates:
                    if closed_bar:
                        await bus.publish("market", {"type": "CANDLE_CLOSED", "data": closed_bar})
                        await self._evaluate_strategies_for_closed_candle(db, quote["trading_symbol"], closed_bar)

            # Monitor SL/Target/MTM on all open positions
            closed_pos_ids = order_engine.monitor_open_positions(db)
            if closed_pos_ids:
                await bus.publish("trading", {"type": "POSITIONS_UPDATED", "closed_ids": closed_pos_ids})

            # Check price alert rules
            active_rules = db.query(PriceAlertRule).filter(PriceAlertRule.is_active == True).all()
            for rule in active_rules:
                try:
                    q = market_data_engine.get_quote(rule.trading_symbol)
                    if not q:
                        continue
                    ltp = Decimal(str(q["ltp"]))
                    hit = (rule.condition == "ABOVE" and ltp >= rule.target_price) or (
                        rule.condition == "BELOW" and ltp <= rule.target_price
                    )
                    if hit:
                        rule.is_active = False
                        rule.triggered_at = now_ist()
                        db.commit()
                        await notification_engine.emit_alert(
                            db=db,
                            user_id=rule.user_id,
                            category="PRICE_ALERT",
                            severity="INFO",
                            title=f"Price Alert: {rule.trading_symbol}",
                            message=f"LTP ₹{ltp} moved {rule.condition} target ₹{rule.target_price}.",
                            trading_symbol=rule.trading_symbol,
                        )
                except Exception as rule_exc:
                    db.rollback()
                    logger.warning("Alert rule %s evaluation error: %s", rule.id, rule_exc)

            await bus.publish("health", {"type": "HEARTBEAT", "data": self.status_snapshot()})
        except Exception as exc:
            db.rollback()
            self.last_error = str(exc)
            logger.exception("Trading worker cycle failed: %s", exc)
        finally:
            db.close()

    async def _evaluate_strategies_for_closed_candle(self, db, symbol: str, closed_bar: dict) -> None:
        enabled = (
            db.query(Strategy)
            .filter(Strategy.is_enabled == True, Strategy.underlying_symbol == symbol, Strategy.timeframe == "5m")
            .all()
        )
        if not enabled:
            return
        candles = market_data_engine.get_candles(db, symbol, interval="5m", limit=150)
        for strat in enabled:
            dedup = (strat.id, symbol, closed_bar["start_time"])
            if dedup in self._evaluated_candle_keys:
                continue
            self._evaluated_candle_keys.add(dedup)

            cond_dicts = [
                {
                    "group_type": c.group_type,
                    "logic_operator": c.logic_operator,
                    "left_operand_json": c.left_operand_json,
                    "operator": c.operator,
                    "right_operand_json": c.right_operand_json,
                }
                for c in strat.conditions
            ]
            sig = evaluate_strategy_on_candles(
                strategy_name=strat.name,
                trade_direction=strat.trade_direction,
                conditions=cond_dicts,
                candles=candles,
                evaluate_intrabar=strat.evaluate_intrabar,
            )
            if not sig:
                continue

            pref = db.query(UserPreference).filter(UserPreference.user_id == strat.user_id).first()
            mode = pref.trading_mode if pref else "PAPER"

            # Smart option contract selection for CE/PE signals
            target_symbol = symbol
            qty = 1
            contract_reason = ""
            if sig["action"] in ("BUY_CE", "BUY_PE"):
                opt_type = "CE" if sig["action"] == "BUY_CE" else "PE"
                sel = select_smart_option_contract(db, underlying_symbol=symbol, option_type=opt_type)
                if not sel["selected"]:
                    db.add(TradingSignal(
                        user_id=strat.user_id,
                        strategy_id=strat.id,
                        strategy_version=strat.active_version,
                        trading_symbol=symbol,
                        underlying_symbol=symbol,
                        timeframe=strat.timeframe,
                        candle_start_time=datetime.fromisoformat(sig["candle_start_time"]),
                        action=sig["action"],
                        signal_price=Decimal(str(sig["signal_price"])),
                        reason=sig["reason"],
                        indicators_snapshot_json=sig["indicators_snapshot"],
                        status="BLOCKED",
                        block_reason=sel["reason"],
                        execution_mode=mode,
                    ))
                    db.commit()
                    continue
                target_symbol = sel["selected"]["trading_symbol"]
                qty = sel["selected"]["lot_size"]
                contract_reason = sel["reason"]

            signal_row = TradingSignal(
                user_id=strat.user_id,
                strategy_id=strat.id,
                strategy_version=strat.active_version,
                trading_symbol=target_symbol,
                underlying_symbol=symbol,
                timeframe=strat.timeframe,
                candle_start_time=datetime.fromisoformat(sig["candle_start_time"]),
                action=sig["action"],
                signal_price=Decimal(str(sig["signal_price"])),
                reason=f"{sig['reason']} {contract_reason}".strip(),
                indicators_snapshot_json=sig["indicators_snapshot"],
                status="GENERATED",
                execution_mode=mode,
            )
            db.add(signal_row)
            db.flush()

            await notification_engine.emit_alert(
                db=db,
                user_id=strat.user_id,
                category="SIGNAL",
                severity="INFO",
                title=f"Signal: {sig['action']} {target_symbol}",
                message=signal_row.reason,
                trading_symbol=target_symbol,
                execution_mode=mode,
                dedup_key=f"sig-{strat.id}-{closed_bar['start_time']}",
            )

            # In OBSERVATION, SIGNAL, or MANUAL_LIVE mode, do not auto-execute orders
            if mode in ("OBSERVATION", "SIGNAL", "MANUAL_LIVE"):
                db.commit()
                continue

            if sig["action"] in ("BUY_CE", "BUY_PE", "BUY"):
                order = order_engine.submit_order(
                    db=db,
                    user_id=strat.user_id,
                    trading_symbol=target_symbol,
                    transaction_type="BUY",
                    quantity=qty,
                    execution_mode=mode,
                    order_type="MARKET",
                    intent="OPEN_LONG",
                    strategy_id=strat.id,
                    strategy_name=strat.name,
                    strategy_version=strat.active_version,
                    signal_id=signal_row.id,
                    reason=signal_row.reason,
                    is_automated=True,
                )
                signal_row.status = "EXECUTED" if order.status in ("FULLY_FILLED", "SUBMITTED", "ACKNOWLEDGED") else ("UNKNOWN" if order.status == "UNKNOWN" else "BLOCKED")
                signal_row.block_reason = order.rejection_reason
                db.commit()


trading_worker = BackgroundTradingWorker()
