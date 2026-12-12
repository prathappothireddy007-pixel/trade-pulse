from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
import os
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.market_hours import now_ist, to_ist
from app.engines.market_data import market_data_engine
from app.models.analytics import BacktestResult, BrokerConnection
from app.models.market import Instrument
from app.models.strategy import Strategy
from app.models.trading import Order, PaperAccount, Position, RiskConfig

settings = get_settings()

LIVE_MODES = ("LIVE", "MANUAL_LIVE", "AUTO_LIVE")
ALL_MODES = ("OBSERVATION", "SIGNAL", "PAPER", "MANUAL_LIVE", "AUTO_LIVE", "LIVE")


def is_live_mode(mode: str) -> bool:
    return (mode or "").upper() in LIVE_MODES


def effective_execution_bucket(mode: str) -> str:
    return "LIVE" if is_live_mode(mode) else "PAPER"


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

    def _static_ip_host_check(self, broker: Optional[BrokerConnection]) -> tuple[bool, str]:
        """Verify live broker requests can only originate from a dedicated static-IP host or static egress proxy."""
        is_vercel = bool(os.getenv("VERCEL"))
        proxy_url = (settings.BROKER_OUTBOUND_PROXY_URL or "").strip()
        expected_primary = (settings.EXPECTED_STATIC_OUTBOUND_IP or "").strip()
        expected_secondary = (settings.SECONDARY_STATIC_OUTBOUND_IP or "").strip()

        if settings.ENFORCE_STATIC_IP_HOST and is_vercel and not proxy_url:
            return (
                False,
                "Dynamic serverless host has no guaranteed static public IP. Run the backend on your Static-IP VPS or configure BROKER_OUTBOUND_PROXY_URL.",
            )
        if expected_primary and broker:
            allowed_ips = {ip for ip in (expected_primary, expected_secondary) if ip}
            if broker.static_ip_address and broker.static_ip_address.strip() not in allowed_ips:
                return (
                    False,
                    f"Broker connection IP ({broker.static_ip_address}) does not match configured static egress IP ({expected_primary}).",
                )
        if proxy_url:
            return True, "Broker requests routed exclusively through configured static outbound proxy."
        if expected_primary:
            return True, f"Persistent backend locked to registered static egress IP ({expected_primary})."
        return True, "Persistent backend host active (configure EXPECTED_STATIC_OUTBOUND_IP for strict IP lock)."

    def get_active_live_broker(self, db: Session, user_id: int) -> Optional[BrokerConnection]:
        return (
            db.query(BrokerConnection)
            .filter(
                BrokerConnection.user_id == user_id,
                BrokerConnection.broker_name != "SIMULATED",
                BrokerConnection.is_enabled == True,
                BrokerConnection.status == "CONNECTED",
            )
            .order_by(BrokerConnection.updated_at.desc())
            .first()
        )

    def get_prelive_checklist(self, db: Session, user_id: int) -> dict[str, Any]:
        cfg = self.get_or_create_config(db, user_id)
        broker = self.get_active_live_broker(db, user_id)
        now = now_ist()
        candidates = (
            db.query(BrokerConnection)
            .filter(
                BrokerConnection.user_id == user_id,
                BrokerConnection.broker_name != "SIMULATED",
                BrokerConnection.status != "REVOKED",
            )
            .order_by(BrokerConnection.updated_at.desc())
            .all()
        )
        active_pending = next(
            (
                c for c in candidates
                if c.status in ("CONNECTED", "PENDING_COMPLIANCE")
                and c.token_expires_at is not None
                and to_ist(c.token_expires_at) > now
            ),
            None,
        )
        any_broker = active_pending or (candidates[0] if candidates else None)
        b_ref = broker or any_broker
        perms = (b_ref.permissions_json or {}) if b_ref else {}
        funds = (b_ref.account_funds_json or {}) if b_ref else {}

        token_valid = bool(
            b_ref
            and b_ref.status in ("CONNECTED", "PENDING_COMPLIANCE")
            and b_ref.token_expires_at is not None
            and to_ist(b_ref.token_expires_at) > now
        )
        inst_count = db.query(Instrument).filter(Instrument.is_active == True).count()
        unknown_orders = (
            db.query(Order)
            .filter(Order.user_id == user_id, Order.execution_mode == "LIVE", Order.status == "UNKNOWN")
            .count()
        )
        reconcile_ok = bool(cfg.live_reconciliation_ok and unknown_orders == 0)
        bt_count = db.query(BacktestResult).filter(BacktestResult.user_id == user_id).count()
        enabled_strats = db.query(Strategy).filter(Strategy.user_id == user_id, Strategy.is_enabled == True).count()
        fresh_ok = not market_data_engine.is_interrupted() and len(market_data_engine.get_all_quotes()) > 0
        funds_synced = bool(funds.get("synced_at") and float(funds.get("available_margin", 0)) >= float(cfg.min_account_balance))
        static_host_ok, static_host_detail = self._static_ip_host_check(b_ref)

        checks = [
            {
                "key": "server_live_flag",
                "label": "Live Execution Availability",
                "passed": bool(settings.ALLOW_LIVE_TRADING),
                "detail": "Live order execution is enabled." if settings.ALLOW_LIVE_TRADING else "Live trading is currently paused on this server; Paper Trading remains active.",
                "required_for": ["MANUAL_LIVE", "AUTO_LIVE"],
            },
            {
                "key": "broker_auth",
                "label": "Broker Authentication & Daily Session Active",
                "passed": token_valid,
                "detail": f"{b_ref.display_name} session active until {to_ist(b_ref.token_expires_at).strftime('%d %b %H:%M IST')}." if token_valid else "No active, non-expired daily broker session.",
                "required_for": ["MANUAL_LIVE", "AUTO_LIVE"],
            },
            {
                "key": "trading_api_perm",
                "label": "Broker Manual Trading API Permission",
                "passed": bool(perms.get("manual_orders")),
                "detail": "Manual order permission enabled." if perms.get("manual_orders") else "Verify broker session to enable manual order API permission.",
                "required_for": ["MANUAL_LIVE", "AUTO_LIVE"],
            },
            {
                "key": "derivatives_perm",
                "label": "Derivatives & Options Buying Permission",
                "passed": bool(perms.get("derivatives") and perms.get("options_buying")),
                "detail": "F&O / Options buying permitted." if (perms.get("derivatives") and perms.get("options_buying")) else "Derivatives/Options buying permission missing on broker profile.",
                "required_for": ["MANUAL_LIVE", "AUTO_LIVE"],
            },
            {
                "key": "sebi_compliance",
                "label": "SEBI Retail Algo Compliance (Static IPv4 & Algo ID)",
                "passed": bool(b_ref and b_ref.sebi_compliance_verified and b_ref.static_ip_verified and b_ref.static_ip_address and b_ref.algo_id and static_host_ok),
                "detail": (
                    f"Static IP {b_ref.static_ip_address} | Algo ID {b_ref.algo_id}"
                    if (b_ref and b_ref.sebi_compliance_verified and b_ref.static_ip_verified and static_host_ok)
                    else (static_host_detail if not static_host_ok else "Complete Static IPv4 whitelist and SEBI compliance verification in Broker Connections.")
                ),
                "required_for": ["MANUAL_LIVE", "AUTO_LIVE"],
            },
            {
                "key": "market_data_fresh",
                "label": "Market Data Feed & Instrument Master",
                "passed": bool(fresh_ok and inst_count > 0),
                "detail": f"{inst_count} active instruments loaded." if (fresh_ok and inst_count > 0) else "Market data interrupted or instrument master empty.",
                "required_for": ["MANUAL_LIVE", "AUTO_LIVE"],
            },
            {
                "key": "risk_configured",
                "label": "Live Risk Limits Explicitly Confirmed",
                "passed": bool(cfg.is_configured_for_live),
                "detail": f"Max daily loss ₹{float(cfg.max_daily_loss):,.0f}, max exposure ₹{float(cfg.max_capital_exposure):,.0f}." if cfg.is_configured_for_live else "Check 'Confirm Risk Limits Reviewed for Live Mode' and click Save Risk Rules.",
                "required_for": ["MANUAL_LIVE", "AUTO_LIVE"],
            },
            {
                "key": "funds_synced",
                "label": "Broker Funds & Margin Synchronized",
                "passed": funds_synced,
                "detail": f"Available margin ₹{float(funds.get('available_margin', 0)):,.2f}" if funds_synced else f"Sync broker funds (>= min ₹{float(cfg.min_account_balance):,.0f}).",
                "required_for": ["MANUAL_LIVE", "AUTO_LIVE"],
            },
            {
                "key": "reconciliation_healthy",
                "label": "Broker Order & Position Reconciliation Healthy",
                "passed": reconcile_ok,
                "detail": "No UNKNOWN orders or reconciliation discrepancies." if reconcile_ok else f"{unknown_orders} unresolved UNKNOWN live order(s) require reconciliation.",
                "required_for": ["MANUAL_LIVE", "AUTO_LIVE"],
            },
            {
                "key": "auto_api_perm",
                "label": "Automated Order Execution API Permission",
                "passed": bool(perms.get("auto_orders")),
                "detail": "Automated algo routing enabled." if perms.get("auto_orders") else "Automated execution permission requires Static IP + SEBI Algo compliance.",
                "required_for": ["AUTO_LIVE"],
            },
            {
                "key": "strategy_simulated",
                "label": "Strategy Enabled & Tested in Simulation / Backtest",
                "passed": bool(bt_count > 0 and enabled_strats > 0),
                "detail": f"{enabled_strats} enabled strategy(ies), {bt_count} backtest(s) recorded." if (bt_count > 0 and enabled_strats > 0) else "Enable a strategy and complete at least one backtest before Auto Live.",
                "required_for": ["AUTO_LIVE"],
            },
        ]

        eligible_manual = all(c["passed"] for c in checks if "MANUAL_LIVE" in c["required_for"])
        eligible_auto = all(c["passed"] for c in checks)
        return {
            "eligible_manual_live": eligible_manual,
            "eligible_auto_live": eligible_auto,
            "checks": checks,
        }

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
        strategy_id: Optional[int] = None,
    ) -> RiskDecision:
        cfg = self.get_or_create_config(db, user_id)
        passed: list[str] = []
        failed: list[str] = []
        mode_upper = (execution_mode or "PAPER").upper()
        live = is_live_mode(mode_upper)
        bucket = effective_execution_bucket(mode_upper)

        is_closing = intent in ("CLOSE_LONG", "CLOSE_SHORT")

        # 1. Mode & Live Trading Compliance Gate
        broker: Optional[BrokerConnection] = None
        if mode_upper in ("OBSERVATION", "SIGNAL"):
            failed.append(f"Order execution is disabled in {mode_upper} mode.")
            return RiskDecision(False, failed[0], passed, failed)

        if is_automated and mode_upper == "MANUAL_LIVE":
            failed.append("Automated strategy orders are blocked in Manual Live mode.")
            return RiskDecision(False, failed[0], passed, failed)

        if live:
            if not settings.ALLOW_LIVE_TRADING:
                failed.append("Live trading is currently paused on this server. Paper Trading remains available.")
            if not is_closing and not cfg.is_configured_for_live:
                failed.append("Risk limits must be explicitly confirmed before enabling live trading.")
            if not is_closing and not cfg.live_reconciliation_ok:
                failed.append("New live entries blocked until UNKNOWN orders / positions are reconciled with broker.")
            broker = self.get_active_live_broker(db, user_id)
            if not broker:
                failed.append("No connected, verified live broker account is active.")
            else:
                if not broker.sebi_compliance_verified or not broker.static_ip_verified:
                    failed.append("SEBI compliance & Static IPv4 whitelist must be verified.")
                static_host_ok, static_host_detail = self._static_ip_host_check(broker)
                if not static_host_ok:
                    failed.append(static_host_detail)
                if broker.token_expires_at and to_ist(broker.token_expires_at) <= now_ist():
                    failed.append("Broker daily session token has expired. Complete official daily login.")
                perms = broker.permissions_json or {}
                if not is_closing:
                    if not is_automated and not perms.get("manual_orders"):
                        failed.append("Broker profile does not have Manual API trading permission.")
                    if is_automated and not perms.get("auto_orders"):
                        failed.append("Broker profile does not have Automated API trading permission.")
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

        # 4. Whitelist & Derivatives / Uncovered short option protection
        if cfg.allowed_instruments_json:
            allowed_syms = {str(x).upper() for x in cfg.allowed_instruments_json}
            if trading_symbol.upper() not in allowed_syms and (inst.underlying_symbol or "").upper() not in allowed_syms:
                failed.append(f"Instrument '{trading_symbol}' is not in allowed_instruments risk list.")
        if is_automated and cfg.allowed_strategies_json and strategy_id is not None:
            if strategy_id not in [int(x) for x in cfg.allowed_strategies_json]:
                failed.append(f"Strategy #{strategy_id} is not authorized in allowed_strategies risk list.")

        if live and broker:
            perms = broker.permissions_json or {}
            if inst.instrument_type in ("CE", "PE", "FUT") and not perms.get("derivatives"):
                failed.append("Derivatives permission missing on connected broker account.")
            if intent == "OPEN_SHORT" and inst.instrument_type in ("CE", "PE") and not perms.get("options_selling"):
                failed.append("Options selling permission disabled on connected broker account.")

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
            .filter(Position.user_id == user_id, Position.execution_mode == bucket, Position.status == "OPEN")
            .all()
        )
        if len(open_positions) >= cfg.max_simultaneous_positions:
            failed.append(f"Open positions ({len(open_positions)}) reached max limit {cfg.max_simultaneous_positions}.")

        existing_exposure = sum(float(p.entry_price) * p.quantity for p in open_positions)
        order_value = float(expected_price) * quantity
        if existing_exposure + order_value > float(cfg.max_capital_exposure):
            failed.append(f"Projected exposure ₹{existing_exposure + order_value:,.2f} exceeds max ₹{float(cfg.max_capital_exposure):,.2f}.")

        # Daily P&L, daily trade counts & SEBI 10 OPS cap
        day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        today_orders = (
            db.query(Order)
            .filter(Order.user_id == user_id, Order.execution_mode == bucket, Order.created_at >= day_start)
            .all()
        )
        if len(today_orders) >= cfg.max_daily_trades:
            failed.append(f"Daily trade limit ({cfg.max_daily_trades}) reached.")

        one_min_ago = now - timedelta(minutes=1)
        one_sec_ago = now - timedelta(seconds=1)
        recent_orders = [o for o in today_orders if o.created_at and to_ist(o.created_at) >= one_min_ago]
        if len(recent_orders) >= cfg.max_orders_per_minute:
            failed.append(f"Order frequency limit ({cfg.max_orders_per_minute}/min) exceeded.")
        sec_orders = [o for o in recent_orders if o.created_at and to_ist(o.created_at) >= one_sec_ago]
        max_ops = broker.api_rate_limit_per_sec if broker else 10
        if len(sec_orders) >= min(max_ops, 10):
            failed.append("SEBI/broker per-second order rate limit (10 OPS max) exceeded.")

        required_margin = order_value if transaction_type == "BUY" else order_value * 3.0
        if not live:
            acct = db.query(PaperAccount).filter(PaperAccount.user_id == user_id).first()
            if acct:
                if acct.available_balance < cfg.min_account_balance:
                    failed.append(f"Available balance ₹{float(acct.available_balance):,.2f} below min ₹{float(cfg.min_account_balance):,.2f}.")
                if Decimal(str(required_margin)) > acct.available_balance:
                    failed.append(f"Insufficient paper margin: required ₹{required_margin:,.2f}, available ₹{float(acct.available_balance):,.2f}.")
        elif broker:
            funds = broker.account_funds_json or {}
            avail_live = float(funds.get("available_margin") or funds.get("available_balance") or 0.0)
            if avail_live < float(cfg.min_account_balance):
                failed.append(f"Broker available margin ₹{avail_live:,.2f} below configured minimum ₹{float(cfg.min_account_balance):,.2f}.")
            if required_margin > avail_live:
                failed.append(f"Insufficient broker margin: estimated ₹{required_margin:,.2f}, available ₹{avail_live:,.2f}.")

        daily_realized = sum(
            float(p.realized_pnl)
            for p in db.query(Position).filter(
                Position.user_id == user_id,
                Position.execution_mode == bucket,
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
