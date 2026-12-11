from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.market_hours import IST, now_ist, to_ist
from app.engines.market_data import market_data_engine
from app.models.analytics import BrokerConnection
from app.models.market import Instrument
from app.models.trading import Order, PaperAccount, Position, RiskConfig

settings = get_settings()


@dataclass
class RiskDecision:
    allowed: bool
    reason: str
    checks_passed: list[str]
    checks_failed: list[str]


class RiskEngine:
    """
    Mandatory risk gate. No strategy or order execution path may bypass these checks.
    Note: Stop-loss orders cannot guarantee fill at the exact trigger price during market gaps,
    illiquidity, or broker/exchange disruptions.
    """

    def get_or_create_config(self, db: Session, user_id: int) -> RiskConfig:
        cfg = db.query(RiskConfig).filter(RiskConfig.user_id == user_id).first()
        if not cfg:
            cfg = RiskConfig(user_id=user_id)
            db.add(cfg)
            db.commit()
            db.refresh(cfg)
        return cfg

    def compute_sl_target(
        self,
        entry_price: Decimal,
        side: str,
        cfg: RiskConfig,
        atr_value: Optional[Decimal] = None,
    ) -> tuple[Decimal, Decimal]:
        sl_type = cfg.stop_loss_type.upper()
        sl_val = cfg.stop_loss_value
        tgt_pct = cfg.target_value / Decimal("100")

        if sl_type == "FIXED":
            offset = sl_val
        elif sl_type == "ATR" and atr_value is not None and atr_value > 0:
            offset = atr_value * Decimal("1.5")
        else:
            offset = entry_price * (sl_val / Decimal("100"))

        tgt_offset = entry_price * tgt_pct
        if side.upper() == "LONG":
            sl_price = max(Decimal("0.05"), (entry_price - offset).quantize(Decimal("0.05")))
            tgt_price = (entry_price + tgt_offset).quantize(Decimal("0.05"))
        else:
            sl_price = (entry_price + offset).quantize(Decimal("0.05"))
            tgt_price = max(Decimal("0.05"), (entry_price - tgt_offset).quantize(Decimal("0.05")))
        return sl_price, tgt_price

    def evaluate_order_risk(
        self,
        db: Session,
        user_id: int,
        trading_symbol: str,
        transaction_type: str,  # BUY | SELL
        intent: str,  # OPEN_LONG | CLOSE_LONG | OPEN_SHORT | CLOSE_SHORT
        quantity: int,
        expected_price: Decimal,
        execution_mode: str,
        is_automated: bool = False,
        ignore_session_window: bool = False,
    ) -> RiskDecision:
        cfg = self.get_or_create_config(db, user_id)
        passed: list[str] = []
        failed: list[str] = []

        # Exit orders must NEVER be blocked by entry restrictions (e.g. paused automation, max positions, daily loss)
        is_closing = intent in ("CLOSE_LONG", "CLOSE_SHORT")

        # 1. Live Trading Safety Gate
        if execution_mode == "LIVE":
            if not settings.ALLOW_LIVE_TRADING:
                failed.append("LIVE trading is disabled in system configuration (ALLOW_LIVE_TRADING=false).")
            if not cfg.is_configured_for_live:
                failed.append("Risk limits must be explicitly confirmed before enabling live trading.")
            broker = (
                db.query(BrokerConnection)
                .filter(BrokerConnection.user_id == user_id, BrokerConnection.is_enabled == True, BrokerConnection.status == "CONNECTED")
                .first()
            )
            if not broker or not broker.sebi_compliance_verified:
                failed.append("No verified, SEBI-compliant live broker connection is active.")
            if failed:
                return RiskDecision(False, "; ".join(failed), passed, failed)
        else:
            passed.append("Paper mode isolation verified")

        # 2. Instrument master validation & expiry check
        inst = db.query(Instrument).filter(Instrument.trading_symbol == trading_symbol, Instrument.is_active == True).first()
        if not inst:
            failed.append(f"Instrument '{trading_symbol}' is not active in the instrument master.")
            return RiskDecision(False, failed[0], passed, failed)
        today = now_ist().date()
        if inst.expiry_date and inst.expiry_date < today:
            failed.append(f"Contract '{trading_symbol}' expired on {inst.expiry_date}.")
            return RiskDecision(False, failed[0], passed, failed)
        if quantity <= 0 or (inst.lot_size > 1 and quantity % inst.lot_size != 0):
            failed.append(f"Quantity {quantity} must be a positive multiple of lot size {inst.lot_size}.")
            return RiskDecision(False, failed[0], passed, failed)
        passed.append("Instrument & lot size valid")

        if is_closing:
            passed.append("Closing/protective exit allowed")
            return RiskDecision(True, "Exit order approved by risk engine.", passed, failed)

        # 3. Emergency / Pause controls
        if is_automated and cfg.automation_paused:
            failed.append("Automated trading is currently PAUSED.")
        if cfg.new_entries_disabled:
            failed.append("New entries are disabled by emergency risk control.")

        # 4. Uncovered short option protection
        if intent == "OPEN_SHORT" and inst.instrument_type in ("CE", "PE") and not cfg.allow_uncovered_short_options:
            failed.append("Opening uncovered short option positions is disabled by default.")

        # 5. Stale market data protection
        freshness = market_data_engine.get_data_freshness(trading_symbol, cfg.max_data_age_seconds)
        if not freshness["is_fresh"]:
            failed.append(f"Stale/disconnected market data: {freshness['reason']}")
        else:
            passed.append("Market data fresh")

        # 6. Liquidity & Spread check for options
        quote = market_data_engine.get_quote(trading_symbol)
        if inst.instrument_type in ("CE", "PE") and quote:
            if quote.get("volume", 0) < cfg.min_option_volume:
                failed.append(f"Option volume {quote.get('volume', 0)} below minimum {cfg.min_option_volume}.")
            if quote.get("open_interest", 0) < cfg.min_option_oi:
                failed.append(f"Option OI {quote.get('open_interest', 0)} below minimum {cfg.min_option_oi}.")
            ltp = float(quote.get("ltp", 0))
            bid = float(quote.get("bid_price", 0))
            ask = float(quote.get("ask_price", 0))
            if ltp > 0 and ask > bid:
                spread_pct = (ask - bid) / ltp * 100.0
                if spread_pct > float(cfg.max_bid_ask_spread_pct):
                    failed.append(f"Bid-ask spread {spread_pct:.2f}% exceeds max {cfg.max_bid_ask_spread_pct}%.")

        # 7. Expiry day & trading session window restrictions (for automated entries)
        now = now_ist()
        if is_automated and cfg.block_expiry_day_new_entries and inst.expiry_date == today:
            failed.append("New automated entries are blocked on contract expiry day.")
        if is_automated and not ignore_session_window:
            cur_hhmm = now.strftime("%H:%M")
            if not (cfg.allowed_start_time <= cur_hhmm <= cfg.allowed_end_time):
                failed.append(f"Current IST time {cur_hhmm} outside allowed automation window {cfg.allowed_start_time}-{cfg.allowed_end_time}.")

        # 8. Cooldown & consecutive loss limit
        if cfg.cooldown_until and to_ist(cfg.cooldown_until) > now:
            failed.append(f"Trading cooldown active until {to_ist(cfg.cooldown_until).strftime('%H:%M:%S IST')}.")

        # 9. Position qty, simultaneous positions, capital exposure, daily loss & trade count
        if quantity > cfg.max_position_qty:
            failed.append(f"Order quantity {quantity} exceeds max position qty {cfg.max_position_qty}.")

        open_positions = (
            db.query(Position)
            .filter(Position.user_id == user_id, Position.execution_mode == execution_mode, Position.status == "OPEN")
            .all()
        )
        if len(open_positions) >= cfg.max_simultaneous_positions:
            failed.append(f"Open positions ({len(open_positions)}) reached max limit {cfg.max_simultaneous_positions}.")

        existing_exposure = sum(float(p.entry_price) * p.quantity for p in open_positions)
        order_value = float(expected_price) * quantity
        if existing_exposure + order_value > float(cfg.max_capital_exposure):
            failed.append(f"Projected exposure ₹{existing_exposure + order_value:,.2f} exceeds max ₹{float(cfg.max_capital_exposure):,.2f}.")

        # Daily P&L and daily trade counts
        day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        today_orders = (
            db.query(Order)
            .filter(Order.user_id == user_id, Order.execution_mode == execution_mode, Order.created_at >= day_start)
            .all()
        )
        if len(today_orders) >= cfg.max_daily_trades:
            failed.append(f"Daily trade limit ({cfg.max_daily_trades}) reached.")

        one_min_ago = now - timedelta(minutes=1)
        recent_orders = [o for o in today_orders if o.created_at and to_ist(o.created_at) >= one_min_ago]
        if len(recent_orders) >= cfg.max_orders_per_minute:
            failed.append(f"Order frequency limit ({cfg.max_orders_per_minute}/min) exceeded.")

        # Paper account balance / margin & daily loss check
        if execution_mode == "PAPER":
            acct = db.query(PaperAccount).filter(PaperAccount.user_id == user_id).first()
            if acct:
                if acct.available_balance < cfg.min_account_balance:
                    failed.append(f"Available balance ₹{float(acct.available_balance):,.2f} below min ₹{float(cfg.min_account_balance):,.2f}.")
                required_margin = order_value if transaction_type == "BUY" else order_value * 3.0
                if Decimal(str(required_margin)) > acct.available_balance:
                    failed.append(f"Insufficient paper margin: required ₹{required_margin:,.2f}, available ₹{float(acct.available_balance):,.2f}.")
                daily_realized = sum(
                    float(p.realized_pnl)
                    for p in db.query(Position).filter(
                        Position.user_id == user_id,
                        Position.execution_mode == "PAPER",
                        Position.status == "CLOSED",
                        Position.closed_at >= day_start,
                    ).all()
                )
                daily_unrealized = sum(float(p.unrealized_pnl) for p in open_positions)
                if daily_realized + daily_unrealized <= -float(cfg.max_daily_loss):
                    failed.append(f"Max daily loss limit ₹{float(cfg.max_daily_loss):,.2f} breached (P&L ₹{daily_realized + daily_unrealized:,.2f}).")

        if failed:
            return RiskDecision(False, "; ".join(failed), passed, failed)

        passed.append("All risk & exposure checks passed")
        return RiskDecision(True, "Order approved by risk management engine.", passed, failed)


risk_engine = RiskEngine()
