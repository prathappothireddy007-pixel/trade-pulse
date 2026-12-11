from decimal import Decimal
from typing import Any, Optional
import uuid

from sqlalchemy.orm import Session

from app.core.market_hours import now_ist
from app.engines.broker_adapter import AuthorizedBrokerPlaceholderAdapter, SimulatedBrokerAdapter
from app.engines.market_data import market_data_engine
from app.engines.risk_engine import risk_engine
from app.models.analytics import Alert, AuditLog, TradingJournal
from app.models.market import Instrument
from app.models.trading import Execution, Order, PaperAccount, Position

VALID_ORDER_STATES = {
    "CREATED",
    "VALIDATED",
    "REJECTED",
    "SUBMITTED",
    "ACKNOWLEDGED",
    "PENDING",
    "PARTIALLY_FILLED",
    "FULLY_FILLED",
    "CANCELLATION_PENDING",
    "CANCELLED",
    "FAILED",
    "UNKNOWN",
}


class OrderExecutionEngine:
    """
    Persistent Order Management System (OMS) with:
    - Strict Paper vs Live isolation
    - Idempotent client_order_id protection
    - Mandatory RiskEngine pre-trade check
    - Full order state lifecycle & realistic charges/slippage
    - Position & PaperAccount accounting
    """

    def __init__(self) -> None:
        self.sim_broker = SimulatedBrokerAdapter()

    def get_or_create_paper_account(self, db: Session, user_id: int) -> PaperAccount:
        acct = db.query(PaperAccount).filter(PaperAccount.user_id == user_id).first()
        if not acct:
            acct = PaperAccount(user_id=user_id)
            db.add(acct)
            db.commit()
            db.refresh(acct)
        return acct

    def _calculate_charges(self, turnover: Decimal, transaction_type: str, is_option: bool, brokerage: Decimal) -> Decimal:
        # Indian market cost model: Flat brokerage + STT (sell side on options) + exchange txn + GST + stamp duty
        stt = turnover * Decimal("0.000625") if (is_option and transaction_type == "SELL") else (
            turnover * Decimal("0.00025") if (not is_option and transaction_type == "SELL") else Decimal("0")
        )
        exch_txn = turnover * Decimal("0.0005")
        gst = (brokerage + exch_txn) * Decimal("0.18")
        stamp = turnover * Decimal("0.00003") if transaction_type == "BUY" else Decimal("0")
        return (brokerage + stt + exch_txn + gst + stamp).quantize(Decimal("0.01"))

    def submit_order(
        self,
        db: Session,
        user_id: int,
        trading_symbol: str,
        transaction_type: str,
        quantity: int,
        execution_mode: str = "PAPER",
        order_type: str = "MARKET",
        price: float = 0.0,
        trigger_price: Optional[float] = None,
        intent: Optional[str] = None,
        strategy_id: Optional[int] = None,
        strategy_name: str = "Manual",
        strategy_version: int = 1,
        signal_id: Optional[int] = None,
        reason: str = "Manual order",
        client_order_id: Optional[str] = None,
        is_automated: bool = False,
        ignore_session_window: bool = False,
    ) -> Order:
        # Idempotency check
        cid = client_order_id or f"TP-{uuid.uuid4().hex[:14].upper()}"
        existing = db.query(Order).filter(Order.client_order_id == cid).first()
        if existing:
            return existing

        tx_type = transaction_type.upper()
        derived_intent = intent or ("OPEN_LONG" if tx_type == "BUY" else "CLOSE_LONG")
        quote = market_data_engine.get_quote(trading_symbol)
        ref_price = Decimal(str(price)) if price and price > 0 else Decimal(str((quote or {}).get("ltp", 100.0)))

        inst = db.query(Instrument).filter(Instrument.trading_symbol == trading_symbol).first()
        exchange = inst.exchange if inst else "NFO"

        order = Order(
            client_order_id=cid,
            user_id=user_id,
            strategy_id=strategy_id,
            signal_id=signal_id,
            execution_mode=execution_mode,
            broker_name="SIMULATED" if execution_mode == "PAPER" else "LIVE_BROKER",
            trading_symbol=trading_symbol,
            exchange=exchange,
            transaction_type=tx_type,
            intent=derived_intent,
            order_type=order_type.upper(),
            quantity=quantity,
            price=Decimal(str(price or 0)),
            trigger_price=Decimal(str(trigger_price)) if trigger_price is not None else None,
            status="CREATED",
            reason=reason,
            is_simulated=(execution_mode != "LIVE"),
        )
        db.add(order)
        db.flush()

        # Mandatory Risk Engine Gate
        decision = risk_engine.evaluate_order_risk(
            db=db,
            user_id=user_id,
            trading_symbol=trading_symbol,
            transaction_type=tx_type,
            intent=derived_intent,
            quantity=quantity,
            expected_price=ref_price,
            execution_mode=execution_mode,
            is_automated=is_automated,
            ignore_session_window=ignore_session_window,
        )
        if not decision.allowed:
            order.status = "REJECTED"
            order.rejection_reason = decision.reason
            db.add(Alert(
                user_id=user_id,
                category="RISK",
                severity="WARNING",
                title=f"Order Blocked: {trading_symbol}",
                message=decision.reason,
                trading_symbol=trading_symbol,
                execution_mode=execution_mode,
            ))
            db.add(AuditLog(
                user_id=user_id,
                action="ORDER_REJECTED_BY_RISK",
                resource=trading_symbol,
                details_json={"client_order_id": cid, "reason": decision.reason},
            ))
            db.commit()
            db.refresh(order)
            return order

        order.status = "VALIDATED"
        db.flush()

        # Route to Paper Simulator or Authorized Live Adapter (strict isolation!)
        if execution_mode == "PAPER":
            acct = self.get_or_create_paper_account(db, user_id)
            self.sim_broker.slippage_bps = float(acct.slippage_bps)
            order.status = "SUBMITTED"
            resp = self.sim_broker.place_order({
                "client_order_id": cid,
                "trading_symbol": trading_symbol,
                "transaction_type": tx_type,
                "order_type": order_type,
                "quantity": quantity,
                "price": float(price or 0),
            })
        else:
            # Never allow paper orders to reach live or unverified live orders to execute
            order.status = "SUBMITTED"
            adapter = AuthorizedBrokerPlaceholderAdapter("LIVE_BROKER")
            resp = adapter.place_order({"client_order_id": cid, "trading_symbol": trading_symbol})

        order.broker_order_id = resp.get("broker_order_id")
        order.status = resp.get("status", "UNKNOWN")
        order.filled_quantity = int(resp.get("filled_quantity", 0))
        fill_px = Decimal(str(resp.get("average_fill_price", 0) or 0))
        order.average_fill_price = fill_px if fill_px > 0 else None
        if order.status == "REJECTED":
            order.rejection_reason = resp.get("message")

        if order.status in ("FULLY_FILLED", "PARTIALLY_FILLED") and order.filled_quantity > 0 and execution_mode == "PAPER":
            self._apply_paper_fill(
                db=db,
                user_id=user_id,
                order=order,
                inst=inst,
                fill_price=fill_px,
                slippage=Decimal(str(resp.get("slippage", 0))),
                strategy_id=strategy_id,
                strategy_name=strategy_name,
                strategy_version=strategy_version,
                reason=reason,
            )

        db.add(AuditLog(
            user_id=user_id,
            action=f"ORDER_{order.status}",
            resource=trading_symbol,
            details_json={"client_order_id": cid, "mode": execution_mode, "qty": quantity, "status": order.status},
        ))
        db.commit()
        db.refresh(order)
        return order

    def _apply_paper_fill(
        self,
        db: Session,
        user_id: int,
        order: Order,
        inst: Optional[Instrument],
        fill_price: Decimal,
        slippage: Decimal,
        strategy_id: Optional[int],
        strategy_name: str,
        strategy_version: int,
        reason: str,
    ) -> None:
        acct = self.get_or_create_paper_account(db, user_id)
        qty = order.filled_quantity
        turnover = fill_price * qty
        is_opt = inst is not None and inst.instrument_type in ("CE", "PE")
        charges = self._calculate_charges(turnover, order.transaction_type, is_opt, acct.brokerage_per_order)

        exec_row = Execution(
            order_id=order.id,
            user_id=user_id,
            execution_mode=order.execution_mode,
            trading_symbol=order.trading_symbol,
            transaction_type=order.transaction_type,
            quantity=qty,
            fill_price=fill_price,
            slippage_amount=slippage * qty,
            charges=charges,
            is_simulated=True,
        )
        db.add(exec_row)
        acct.total_charges += charges

        # Check if closing an existing OPEN position
        if order.intent in ("CLOSE_LONG", "CLOSE_SHORT"):
            target_side = "LONG" if order.intent == "CLOSE_LONG" else "SHORT"
            pos = (
                db.query(Position)
                .filter(
                    Position.user_id == user_id,
                    Position.execution_mode == order.execution_mode,
                    Position.trading_symbol == order.trading_symbol,
                    Position.side == target_side,
                    Position.status == "OPEN",
                )
                .first()
            )
            if pos:
                close_qty = min(pos.quantity, qty)
                gross_pnl = (
                    (fill_price - pos.entry_price) * close_qty
                    if pos.side == "LONG"
                    else (pos.entry_price - fill_price) * close_qty
                )
                net_pnl = gross_pnl - charges - pos.charges
                margin_released = pos.entry_price * close_qty * (Decimal("1") if pos.side == "LONG" else Decimal("3"))
                acct.used_margin = max(Decimal("0"), acct.used_margin - margin_released)
                acct.available_balance += margin_released + gross_pnl - charges
                acct.realized_pnl += net_pnl

                pos.current_price = fill_price
                pos.exit_price = fill_price
                pos.realized_pnl = net_pnl
                pos.unrealized_pnl = Decimal("0")
                pos.charges += charges
                pos.status = "CLOSED"
                pos.exit_reason = reason
                pos.closed_at = now_ist()

                # Update risk consecutive loss / cooldown if loss
                cfg = risk_engine.get_or_create_config(db, user_id)
                if net_pnl < 0:
                    recent_closed = (
                        db.query(Position)
                        .filter(Position.user_id == user_id, Position.execution_mode == order.execution_mode, Position.status == "CLOSED")
                        .order_by(Position.closed_at.desc())
                        .limit(cfg.consecutive_loss_limit)
                        .all()
                    )
                    if len(recent_closed) >= cfg.consecutive_loss_limit and all(p.realized_pnl < 0 for p in recent_closed):
                        from datetime import timedelta
                        cfg.cooldown_until = now_ist() + timedelta(minutes=cfg.cooldown_minutes)
                        db.add(Alert(
                            user_id=user_id,
                            category="RISK",
                            severity="CRITICAL",
                            title="Consecutive Loss Cooldown Activated",
                            message=f"{cfg.consecutive_loss_limit} consecutive losing trades detected. Automated entries paused for {cfg.cooldown_minutes} min.",
                            execution_mode=order.execution_mode,
                        ))

                # Auto-create trading journal entry
                db.add(TradingJournal(
                    user_id=user_id,
                    position_id=pos.id,
                    trade_date=now_ist().strftime("%Y-%m-%d"),
                    trading_symbol=pos.trading_symbol,
                    strategy_name=pos.strategy_name,
                    execution_mode=pos.execution_mode,
                    entry_price=pos.entry_price,
                    exit_price=fill_price,
                    pnl=net_pnl,
                    entry_reason=pos.entry_reason,
                    exit_reason=reason,
                    risk_settings_summary=f"SL: ₹{pos.stop_loss or '-'}, Target: ₹{pos.target_price or '-'}",
                    tags_json=[pos.contract_type, pos.execution_mode],
                ))

                db.add(Alert(
                    user_id=user_id,
                    category="ORDER",
                    severity="SUCCESS" if net_pnl >= 0 else "WARNING",
                    title=f"Position Closed (Paper): {pos.trading_symbol}",
                    message=f"Exited {close_qty} qty @ ₹{fill_price} | Net P&L: ₹{net_pnl:.2f} | Reason: {reason}",
                    trading_symbol=pos.trading_symbol,
                    execution_mode=order.execution_mode,
                ))
                return

        # Otherwise OPEN a new position
        side = "LONG" if order.transaction_type == "BUY" else "SHORT"
        margin_used = turnover * (Decimal("1") if side == "LONG" else Decimal("3"))
        acct.available_balance = max(Decimal("0"), acct.available_balance - margin_used - charges)
        acct.used_margin += margin_used

        cfg = risk_engine.get_or_create_config(db, user_id)
        sl_price, tgt_price = risk_engine.compute_sl_target(fill_price, side, cfg)

        pos = Position(
            user_id=user_id,
            strategy_id=strategy_id,
            strategy_name=strategy_name,
            strategy_version=strategy_version,
            execution_mode=order.execution_mode,
            trading_symbol=order.trading_symbol,
            underlying_symbol=(inst.underlying_symbol or inst.symbol) if inst else order.trading_symbol,
            exchange=order.exchange,
            contract_type=inst.instrument_type if inst else "EQ",
            side=side,
            quantity=qty,
            entry_price=fill_price,
            current_price=fill_price,
            stop_loss=sl_price,
            target_price=tgt_price,
            trailing_sl_enabled=cfg.trailing_sl_enabled,
            trailing_sl_pct=cfg.trailing_sl_pct,
            highest_price=fill_price,
            lowest_price=fill_price,
            charges=charges,
            status="OPEN",
            entry_reason=reason,
            risk_snapshot_json={
                "sl_type": cfg.stop_loss_type,
                "sl_value": float(cfg.stop_loss_value),
                "target_pct": float(cfg.target_value),
            },
            is_simulated=True,
        )
        db.add(pos)
        db.add(Alert(
            user_id=user_id,
            category="ORDER",
            severity="INFO",
            title=f"Position Opened (Paper): {order.trading_symbol}",
            message=f"{order.transaction_type} {qty} qty @ ₹{fill_price} | SL ₹{sl_price} | Target ₹{tgt_price}",
            trading_symbol=order.trading_symbol,
            execution_mode=order.execution_mode,
        ))

    def monitor_open_positions(self, db: Session) -> list[int]:
        """
        Updates MTM unrealized P&L, trailing stop-loss, and executes protective exits when SL or Target hits.
        Runs even when new entries are paused!
        """
        open_positions = db.query(Position).filter(Position.status == "OPEN").all()
        closed_ids: list[int] = []
        for pos in open_positions:
            q = market_data_engine.get_quote(pos.trading_symbol)
            if not q:
                continue
            ltp = Decimal(str(q["ltp"]))
            pos.current_price = ltp
            if pos.side == "LONG":
                pos.unrealized_pnl = (ltp - pos.entry_price) * pos.quantity
                if ltp > pos.highest_price:
                    pos.highest_price = ltp
                    if pos.trailing_sl_enabled and pos.trailing_sl_pct > 0:
                        new_tsl = (ltp * (Decimal("1") - pos.trailing_sl_pct / Decimal("100"))).quantize(Decimal("0.05"))
                        if pos.stop_loss is None or new_tsl > pos.stop_loss:
                            pos.stop_loss = new_tsl
                hit_sl = pos.stop_loss is not None and ltp <= pos.stop_loss
                hit_tgt = pos.target_price is not None and ltp >= pos.target_price
            else:
                pos.unrealized_pnl = (pos.entry_price - ltp) * pos.quantity
                if pos.lowest_price == 0 or ltp < pos.lowest_price:
                    pos.lowest_price = ltp
                hit_sl = pos.stop_loss is not None and ltp >= pos.stop_loss
                hit_tgt = pos.target_price is not None and ltp <= pos.target_price

            if hit_sl or hit_tgt:
                exit_reason = (
                    f"Stop-Loss triggered at ₹{ltp} (SL ₹{pos.stop_loss})"
                    if hit_sl
                    else f"Target Profit triggered at ₹{ltp} (Target ₹{pos.target_price})"
                )
                self.submit_order(
                    db=db,
                    user_id=pos.user_id,
                    trading_symbol=pos.trading_symbol,
                    transaction_type="SELL" if pos.side == "LONG" else "BUY",
                    quantity=pos.quantity,
                    execution_mode=pos.execution_mode,
                    order_type="MARKET",
                    intent="CLOSE_LONG" if pos.side == "LONG" else "CLOSE_SHORT",
                    strategy_id=pos.strategy_id,
                    strategy_name=pos.strategy_name,
                    reason=exit_reason,
                    is_automated=True,
                    ignore_session_window=True,
                )
                closed_ids.append(pos.id)

        db.commit()
        return closed_ids

    def cancel_pending_orders(self, db: Session, user_id: int, execution_mode: str) -> int:
        pending = (
            db.query(Order)
            .filter(
                Order.user_id == user_id,
                Order.execution_mode == execution_mode,
                Order.status.in_(["PENDING", "SUBMITTED", "ACKNOWLEDGED", "PARTIALLY_FILLED"]),
            )
            .all()
        )
        count = 0
        for o in pending:
            o.status = "CANCELLED"
            o.rejection_reason = "Cancelled via emergency control."
            count += 1
        db.commit()
        return count


order_engine = OrderExecutionEngine()
