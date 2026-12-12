from datetime import timedelta
from decimal import Decimal
from typing import Any, Optional
import uuid

import httpx
from sqlalchemy.orm import Session

from app.core.market_hours import now_ist
from app.core.security import SecretVault
from app.engines.broker_adapter import (
    SimulatedBrokerAdapter,
    get_live_broker_adapter,
)
from app.engines.market_data import market_data_engine
from app.engines.risk_engine import effective_execution_bucket, is_live_mode, risk_engine
from app.models.analytics import Alert, AuditLog, BrokerConnection, TradingJournal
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

NON_TERMINAL_ORDER_STATES = {"PENDING", "SUBMITTED", "ACKNOWLEDGED", "PARTIALLY_FILLED", "UNKNOWN", "CANCELLATION_PENDING"}


class OrderExecutionEngine:
    """
    Persistent Order Management System (OMS) with:
    - Strict Paper vs Live isolation
    - Idempotent client_order_id protection
    - Mandatory RiskEngine pre-trade check
    - Official broker adapter execution + timeout->UNKNOWN + reconciliation
    - Partial exits, order modifications, and SL/Target tracking
    """

    def __init__(self) -> None:
        self.sim_broker = SimulatedBrokerAdapter()
        self.vault = SecretVault()

    def get_or_create_paper_account(self, db: Session, user_id: int) -> PaperAccount:
        acct = db.query(PaperAccount).filter(PaperAccount.user_id == user_id).first()
        if not acct:
            acct = PaperAccount(user_id=user_id)
            db.add(acct)
            db.commit()
            db.refresh(acct)
        return acct

    def _calculate_charges(self, turnover: Decimal, transaction_type: str, is_option: bool, brokerage: Decimal) -> Decimal:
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
        product: str = "MIS",
        intent: Optional[str] = None,
        strategy_id: Optional[int] = None,
        strategy_name: str = "Manual",
        strategy_version: int = 1,
        signal_id: Optional[int] = None,
        reason: str = "Manual order",
        client_order_id: Optional[str] = None,
        is_automated: bool = False,
        ignore_session_window: bool = False,
        stop_loss_override: Optional[float] = None,
        target_price_override: Optional[float] = None,
        broker_client: Optional[httpx.Client] = None,
    ) -> Order:
        cid = client_order_id or f"TP-{uuid.uuid4().hex[:14].upper()}"
        existing = db.query(Order).filter(Order.client_order_id == cid).first()
        if existing:
            return existing

        tx_type = transaction_type.upper()
        derived_intent = intent or ("OPEN_LONG" if tx_type == "BUY" else "CLOSE_LONG")
        live = is_live_mode(execution_mode)
        bucket = effective_execution_bucket(execution_mode)

        quote = market_data_engine.get_quote(trading_symbol)
        ref_price = Decimal(str(price)) if price and price > 0 else Decimal(str((quote or {}).get("ltp", 100.0)))

        inst = db.query(Instrument).filter(Instrument.trading_symbol == trading_symbol).first()
        exchange = inst.exchange if inst else "NFO"
        broker_conn = risk_engine.get_active_live_broker(db, user_id) if live else None

        order = Order(
            client_order_id=cid,
            user_id=user_id,
            strategy_id=strategy_id,
            signal_id=signal_id,
            execution_mode=bucket,
            broker_name=(broker_conn.broker_name if (live and broker_conn) else ("LIVE_BROKER" if live else "SIMULATED")),
            trading_symbol=trading_symbol,
            exchange=exchange,
            transaction_type=tx_type,
            intent=derived_intent,
            order_type=order_type.upper(),
            product=product.upper(),
            quantity=quantity,
            price=Decimal(str(price or 0)),
            trigger_price=Decimal(str(trigger_price)) if trigger_price is not None else None,
            algo_id=(broker_conn.algo_id if broker_conn else None),
            margin_required=(ref_price * quantity * (Decimal("3") if (derived_intent == "OPEN_SHORT") else Decimal("1"))).quantize(Decimal("0.01")),
            status="CREATED",
            reason=reason,
            is_simulated=(not live),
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
            strategy_id=strategy_id,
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
                execution_mode=bucket,
            ))
            db.add(AuditLog(
                user_id=user_id,
                action="ORDER_REJECTED_BY_RISK",
                resource=trading_symbol,
                details_json={"client_order_id": cid, "mode": execution_mode, "reason": decision.reason},
            ))
            db.commit()
            db.refresh(order)
            return order

        order.status = "VALIDATED"
        db.flush()

        if not live:
            acct = self.get_or_create_paper_account(db, user_id)
            self.sim_broker.slippage_bps = float(acct.slippage_bps)
            order.status = "SUBMITTED"
            resp = self.sim_broker.place_order({
                "client_order_id": cid,
                "trading_symbol": trading_symbol,
                "exchange": exchange,
                "transaction_type": tx_type,
                "order_type": order_type,
                "product": product,
                "quantity": quantity,
                "price": float(price or 0),
                "trigger_price": trigger_price,
            })
        else:
            assert broker_conn is not None
            creds = self.vault.decrypt_json(broker_conn.encrypted_credentials) if broker_conn.encrypted_credentials else {}
            adapter = get_live_broker_adapter(
                broker_conn.broker_name,
                creds,
                sandbox_mode=broker_conn.sandbox_mode,
                http_client=broker_client,
            )
            order.status = "SUBMITTED"
            resp = adapter.place_order({
                "client_order_id": cid,
                "trading_symbol": trading_symbol,
                "exchange": exchange,
                "transaction_type": tx_type,
                "order_type": order_type,
                "product": product,
                "quantity": quantity,
                "price": float(price or 0),
                "trigger_price": float(trigger_price or 0),
                "algo_id": broker_conn.algo_id or "99999",
            })

        order.broker_order_id = resp.get("broker_order_id") or None
        order.exchange_order_id = resp.get("exchange_order_id")
        order.status = resp.get("status", "UNKNOWN")
        order.filled_quantity = int(resp.get("filled_quantity", 0))
        fill_px = Decimal(str(resp.get("average_fill_price", 0) or 0))
        order.average_fill_price = fill_px if fill_px > 0 else None
        if order.status in ("REJECTED", "FAILED", "UNKNOWN"):
            order.rejection_reason = resp.get("message")

        if order.status == "UNKNOWN" and live:
            cfg = risk_engine.get_or_create_config(db, user_id)
            cfg.live_reconciliation_ok = False
            db.add(Alert(
                user_id=user_id,
                category="SYSTEM",
                severity="CRITICAL",
                title=f"UNKNOWN Live Order Status: {trading_symbol}",
                message=f"{resp.get('message')} Automated live entries paused until reconciled.",
                trading_symbol=trading_symbol,
                execution_mode=bucket,
            ))

        if order.status in ("FULLY_FILLED", "PARTIALLY_FILLED") and order.filled_quantity > 0:
            self._apply_fill(
                db=db,
                user_id=user_id,
                order=order,
                inst=inst,
                fill_price=fill_px if fill_px > 0 else ref_price,
                slippage=Decimal(str(resp.get("slippage", 0))),
                strategy_id=strategy_id,
                strategy_name=strategy_name,
                strategy_version=strategy_version,
                reason=reason,
                is_simulated=(not live),
                stop_loss_override=stop_loss_override,
                target_price_override=target_price_override,
            )

        db.add(AuditLog(
            user_id=user_id,
            action=f"ORDER_{order.status}",
            resource=trading_symbol,
            details_json={"client_order_id": cid, "broker_order_id": order.broker_order_id, "mode": execution_mode, "qty": quantity, "filled": order.filled_quantity, "status": order.status},
        ))
        db.commit()
        db.refresh(order)
        return order

    def _apply_fill(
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
        is_simulated: bool,
        stop_loss_override: Optional[float] = None,
        target_price_override: Optional[float] = None,
        filled_delta: Optional[int] = None,
    ) -> None:
        qty = filled_delta if filled_delta is not None else order.filled_quantity
        if qty <= 0:
            return
        turnover = fill_price * qty
        is_opt = inst is not None and inst.instrument_type in ("CE", "PE")
        acct = self.get_or_create_paper_account(db, user_id) if is_simulated else None
        charges = self._calculate_charges(turnover, order.transaction_type, is_opt, acct.brokerage_per_order if acct else Decimal("20"))
        order.broker_charges += charges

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
            is_simulated=is_simulated,
        )
        db.add(exec_row)
        if acct:
            acct.total_charges += charges

        mode_label = "Paper" if is_simulated else "LIVE"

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
                prop_open_charges = (pos.charges * Decimal(close_qty) / Decimal(max(pos.quantity, 1))).quantize(Decimal("0.01"))
                net_pnl = gross_pnl - charges - prop_open_charges
                if acct:
                    margin_released = pos.entry_price * close_qty * (Decimal("1") if pos.side == "LONG" else Decimal("3"))
                    acct.used_margin = max(Decimal("0"), acct.used_margin - margin_released)
                    acct.available_balance += margin_released + gross_pnl - charges
                    acct.realized_pnl += net_pnl

                remaining_qty = pos.quantity - close_qty
                pos.current_price = fill_price
                pos.realized_pnl += net_pnl
                if remaining_qty > 0:
                    pos.quantity = remaining_qty
                    pos.charges = max(Decimal("0"), pos.charges - prop_open_charges)
                    pos.unrealized_pnl = (
                        (fill_price - pos.entry_price) * remaining_qty
                        if pos.side == "LONG"
                        else (pos.entry_price - fill_price) * remaining_qty
                    )
                    pos.exit_reason = f"Partial exit {close_qty} qty: {reason}"
                else:
                    pos.exit_price = fill_price
                    pos.unrealized_pnl = Decimal("0")
                    pos.charges += charges
                    pos.status = "CLOSED"
                    pos.exit_reason = reason
                    pos.closed_at = now_ist()

                cfg = risk_engine.get_or_create_config(db, user_id)
                if net_pnl < 0 and remaining_qty == 0:
                    recent_closed = (
                        db.query(Position)
                        .filter(Position.user_id == user_id, Position.execution_mode == order.execution_mode, Position.status == "CLOSED")
                        .order_by(Position.closed_at.desc())
                        .limit(cfg.consecutive_loss_limit)
                        .all()
                    )
                    if len(recent_closed) >= cfg.consecutive_loss_limit and all(p.realized_pnl < 0 for p in recent_closed):
                        cfg.cooldown_until = now_ist() + timedelta(minutes=cfg.cooldown_minutes)
                        db.add(Alert(
                            user_id=user_id,
                            category="RISK",
                            severity="CRITICAL",
                            title="Consecutive Loss Cooldown Activated",
                            message=f"{cfg.consecutive_loss_limit} consecutive losing trades detected. Automated entries paused for {cfg.cooldown_minutes} min.",
                            execution_mode=order.execution_mode,
                        ))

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
                    risk_settings_summary=f"SL: ₹{pos.stop_loss or '-'}, Target: ₹{pos.target_price or '-'} ({pos.protection_mode})",
                    tags_json=[pos.contract_type, pos.execution_mode, "PARTIAL_EXIT" if remaining_qty > 0 else "FULL_EXIT"],
                ))

                db.add(Alert(
                    user_id=user_id,
                    category="ORDER",
                    severity="SUCCESS" if net_pnl >= 0 else "WARNING",
                    title=f"Position {'Reduced' if remaining_qty > 0 else 'Closed'} ({mode_label}): {pos.trading_symbol}",
                    message=f"Exited {close_qty} qty @ ₹{fill_price} | Net P&L: ₹{net_pnl:.2f} | Reason: {reason}",
                    trading_symbol=pos.trading_symbol,
                    execution_mode=order.execution_mode,
                ))
                return

        # Open new position
        side = "LONG" if order.transaction_type == "BUY" else "SHORT"
        margin_used = turnover * (Decimal("1") if side == "LONG" else Decimal("3"))
        if acct:
            acct.available_balance = max(Decimal("0"), acct.available_balance - margin_used - charges)
            acct.used_margin += margin_used

        cfg = risk_engine.get_or_create_config(db, user_id)
        sl_price, tgt_price = risk_engine.compute_sl_target(fill_price, side, cfg)
        if stop_loss_override is not None and stop_loss_override > 0:
            sl_price = Decimal(str(stop_loss_override))
        if target_price_override is not None and target_price_override > 0:
            tgt_price = Decimal(str(target_price_override))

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
            protection_mode="BACKEND_MONITORED",
            entry_reason=reason,
            risk_snapshot_json={
                "sl_type": cfg.stop_loss_type,
                "sl_value": float(cfg.stop_loss_value),
                "target_pct": float(cfg.target_value),
            },
            is_simulated=is_simulated,
        )
        db.add(pos)
        db.add(Alert(
            user_id=user_id,
            category="ORDER",
            severity="INFO",
            title=f"Position Opened ({mode_label}): {order.trading_symbol}",
            message=f"{order.transaction_type} {qty} qty @ ₹{fill_price} | SL ₹{sl_price} | Target ₹{tgt_price}",
            trading_symbol=order.trading_symbol,
            execution_mode=order.execution_mode,
        ))

    def modify_order(
        self,
        db: Session,
        user_id: int,
        order_id: int,
        price: Optional[float] = None,
        trigger_price: Optional[float] = None,
        quantity: Optional[int] = None,
        broker_client: Optional[httpx.Client] = None,
    ) -> Order:
        o = db.query(Order).filter(Order.id == order_id, Order.user_id == user_id).first()
        if not o:
            raise ValueError("Order not found.")
        if o.status not in ("PENDING", "SUBMITTED", "ACKNOWLEDGED", "PARTIALLY_FILLED"):
            raise ValueError(f"Cannot modify order in state {o.status}.")

        if o.execution_mode == "LIVE" and o.broker_order_id:
            conn = risk_engine.get_active_live_broker(db, user_id)
            if not conn:
                raise ValueError("No active live broker connection to modify order.")
            creds = self.vault.decrypt_json(conn.encrypted_credentials) if conn.encrypted_credentials else {}
            adapter = get_live_broker_adapter(conn.broker_name, creds, sandbox_mode=conn.sandbox_mode, http_client=broker_client)
            res = adapter.modify_order(o.broker_order_id, {
                "order_type": o.order_type,
                "price": price if price is not None else float(o.price),
                "trigger_price": trigger_price if trigger_price is not None else float(o.trigger_price or 0),
                "quantity": quantity if quantity is not None else o.quantity,
            })
            if res.get("status") == "FAILED":
                raise ValueError(res.get("message") or "Broker rejected order modification.")

        if price is not None:
            o.price = Decimal(str(price))
        if trigger_price is not None:
            o.trigger_price = Decimal(str(trigger_price))
        if quantity is not None and quantity >= o.filled_quantity:
            o.quantity = quantity
        db.add(AuditLog(user_id=user_id, action="ORDER_MODIFIED", resource=o.trading_symbol, details_json={"order_id": o.id, "price": float(o.price), "trigger_price": float(o.trigger_price or 0), "quantity": o.quantity}))
        db.commit()
        db.refresh(o)
        return o

    def cancel_order_by_id(
        self,
        db: Session,
        user_id: int,
        order_id: int,
        broker_client: Optional[httpx.Client] = None,
    ) -> Order:
        o = db.query(Order).filter(Order.id == order_id, Order.user_id == user_id).first()
        if not o:
            raise ValueError("Order not found.")
        if o.status in ("FULLY_FILLED", "CANCELLED", "REJECTED"):
            raise ValueError(f"Cannot cancel order in state {o.status}.")
        if o.execution_mode == "LIVE" and o.broker_order_id:
            conn = risk_engine.get_active_live_broker(db, user_id)
            if not conn:
                raise ValueError("No active live broker connection to cancel order.")
            creds = self.vault.decrypt_json(conn.encrypted_credentials) if conn.encrypted_credentials else {}
            adapter = get_live_broker_adapter(conn.broker_name, creds, sandbox_mode=conn.sandbox_mode, http_client=broker_client)
            res = adapter.cancel_order(o.broker_order_id)
            if res.get("status") == "FAILED":
                raise ValueError(res.get("message") or "Broker failed to cancel order.")
        o.status = "CANCELLED"
        db.add(AuditLog(user_id=user_id, action="ORDER_CANCELLED", resource=o.trading_symbol, details_json={"order_id": o.id}))
        db.commit()
        db.refresh(o)
        return o

    def reconcile_live_orders(
        self,
        db: Session,
        user_id: int,
        conn: BrokerConnection,
        broker_client: Optional[httpx.Client] = None,
    ) -> dict[str, Any]:
        creds = self.vault.decrypt_json(conn.encrypted_credentials) if conn.encrypted_credentials else {}
        adapter = get_live_broker_adapter(conn.broker_name, creds, sandbox_mode=conn.sandbox_mode, http_client=broker_client)

        open_orders = (
            db.query(Order)
            .filter(
                Order.user_id == user_id,
                Order.execution_mode == "LIVE",
                Order.status.in_(list(NON_TERMINAL_ORDER_STATES)),
            )
            .all()
        )
        updated_orders = []
        discrepancies = []

        for o in open_orders:
            res = adapter.get_order_status(o.client_order_id, o.broker_order_id)
            new_status = res.get("status", "UNKNOWN")
            if new_status == "UNKNOWN":
                discrepancies.append(f"Order {o.client_order_id} remains UNKNOWN: {res.get('message')}")
                continue
            prev_filled = o.filled_quantity
            new_filled = int(res.get("filled_quantity") or 0)
            o.status = new_status
            o.exchange_order_id = res.get("exchange_order_id") or o.exchange_order_id
            if res.get("broker_order_id"):
                o.broker_order_id = res["broker_order_id"]
            if new_status in ("REJECTED", "FAILED"):
                o.rejection_reason = res.get("message")
            delta = max(0, new_filled - prev_filled)
            if delta > 0:
                fill_px = Decimal(str(res.get("average_fill_price") or o.price or 100.0))
                o.filled_quantity = new_filled
                o.average_fill_price = fill_px
                inst = db.query(Instrument).filter(Instrument.trading_symbol == o.trading_symbol).first()
                self._apply_fill(
                    db=db,
                    user_id=user_id,
                    order=o,
                    inst=inst,
                    fill_price=fill_px,
                    slippage=Decimal("0"),
                    strategy_id=o.strategy_id,
                    strategy_name="Reconciled Live",
                    strategy_version=1,
                    reason=f"Reconciled fill from {conn.broker_name}",
                    is_simulated=False,
                    filled_delta=delta,
                )
            updated_orders.append({"client_order_id": o.client_order_id, "status": o.status, "filled": o.filled_quantity})

        db.flush()
        broker_positions = adapter.get_positions()
        local_open = db.query(Position).filter(Position.user_id == user_id, Position.execution_mode == "LIVE", Position.status == "OPEN").all()
        if len(broker_positions) != len(local_open) and (broker_positions or local_open):
            discrepancies.append(f"Position count mismatch: broker={len(broker_positions)} vs local={len(local_open)}.")

        cfg = risk_engine.get_or_create_config(db, user_id)
        remaining_unknown = db.query(Order).filter(Order.user_id == user_id, Order.execution_mode == "LIVE", Order.status == "UNKNOWN").count()
        cfg.live_reconciliation_ok = (remaining_unknown == 0 and len(discrepancies) == 0)
        conn.last_reconciled_at = now_ist()

        db.add(AuditLog(
            user_id=user_id,
            action="BROKER_RECONCILED",
            resource=conn.broker_name,
            details_json={"updated": len(updated_orders), "discrepancies": discrepancies, "reconciliation_ok": cfg.live_reconciliation_ok},
        ))
        db.commit()
        return {
            "reconciled_at": conn.last_reconciled_at.isoformat(),
            "updated_orders": updated_orders,
            "broker_positions_count": len(broker_positions),
            "local_positions_count": len(local_open),
            "discrepancies": discrepancies,
            "live_reconciliation_ok": cfg.live_reconciliation_ok,
        }

    def monitor_open_positions(self, db: Session) -> list[int]:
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
        bucket = effective_execution_bucket(execution_mode)
        pending = (
            db.query(Order)
            .filter(
                Order.user_id == user_id,
                Order.execution_mode == bucket,
                Order.status.in_(["PENDING", "SUBMITTED", "ACKNOWLEDGED", "PARTIALLY_FILLED"]),
            )
            .all()
        )
        count = 0
        for o in pending:
            try:
                self.cancel_order_by_id(db, user_id, o.id)
                count += 1
            except Exception:
                o.status = "CANCELLED"
                o.rejection_reason = "Cancelled via emergency control."
                count += 1
        db.commit()
        return count


order_engine = OrderExecutionEngine()
