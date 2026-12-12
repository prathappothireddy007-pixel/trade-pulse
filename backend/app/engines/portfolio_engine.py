from collections import defaultdict
import csv
import io
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.core.market_hours import now_ist, to_ist
from app.engines.order_engine import order_engine
from app.models.trading import Execution, Holding, PaperAccount, Position


def get_portfolio_summary(db: Session, user_id: int, execution_mode: str = "PAPER") -> dict[str, Any]:
    acct = order_engine.get_or_create_paper_account(db, user_id)
    open_positions = (
        db.query(Position)
        .filter(Position.user_id == user_id, Position.execution_mode == execution_mode, Position.status == "OPEN")
        .order_by(Position.opened_at.desc())
        .all()
    )
    closed_positions = (
        db.query(Position)
        .filter(Position.user_id == user_id, Position.execution_mode == execution_mode, Position.status == "CLOSED")
        .order_by(Position.closed_at.desc())
        .all()
    )
    holdings = (
        db.query(Holding)
        .filter(Holding.user_id == user_id, Holding.execution_mode == execution_mode)
        .all()
    )

    today_str = now_ist().strftime("%Y-%m-%d")
    unrealized_pnl = sum(float(p.unrealized_pnl) for p in open_positions)
    realized_pnl = sum(float(p.realized_pnl) for p in closed_positions)
    today_realized = sum(
        float(p.realized_pnl)
        for p in closed_positions
        if p.closed_at and to_ist(p.closed_at).strftime("%Y-%m-%d") == today_str
    )
    today_pnl = today_realized + unrealized_pnl
    total_charges = sum(float(p.charges) for p in open_positions) + sum(float(p.charges) for p in closed_positions)
    capital_exposure = sum(float(p.entry_price) * p.quantity for p in open_positions)

    if execution_mode == "PAPER":
        avail = float(acct.available_balance)
        used = float(acct.used_margin)
        equity = avail + used + unrealized_pnl
        starting_bal = float(acct.starting_balance)
    else:
        from app.engines.risk_engine import risk_engine
        broker = risk_engine.get_active_live_broker(db, user_id)
        funds = (broker.account_funds_json or {}) if broker else {}
        avail = float(funds.get("available_balance", 0.0))
        used = float(funds.get("used_margin", 0.0))
        equity = float(funds.get("equity", avail + used)) + unrealized_pnl
        starting_bal = float(funds.get("equity", avail + used))

    def _serialize_pos(p: Position) -> dict[str, Any]:
        return {
            "id": p.id,
            "trading_symbol": p.trading_symbol,
            "underlying_symbol": p.underlying_symbol,
            "exchange": p.exchange,
            "contract_type": p.contract_type,
            "side": p.side,
            "quantity": p.quantity,
            "entry_price": float(p.entry_price),
            "current_price": float(p.current_price),
            "exit_price": float(p.exit_price) if p.exit_price is not None else None,
            "stop_loss": float(p.stop_loss) if p.stop_loss is not None else None,
            "target_price": float(p.target_price) if p.target_price is not None else None,
            "trailing_sl_enabled": p.trailing_sl_enabled,
            "realized_pnl": round(float(p.realized_pnl), 2),
            "unrealized_pnl": round(float(p.unrealized_pnl), 2),
            "charges": round(float(p.charges), 2),
            "status": p.status,
            "protection_mode": getattr(p, "protection_mode", "BACKEND_MONITORED"),
            "strategy_name": p.strategy_name,
            "execution_mode": p.execution_mode,
            "is_simulated": p.is_simulated,
            "entry_reason": p.entry_reason,
            "exit_reason": p.exit_reason,
            "opened_at": to_ist(p.opened_at).isoformat() if p.opened_at else None,
            "closed_at": to_ist(p.closed_at).isoformat() if p.closed_at else None,
        }

    return {
        "execution_mode": execution_mode,
        "is_simulated": execution_mode != "LIVE",
        "starting_balance": round(starting_bal, 2),
        "available_funds": round(avail, 2),
        "used_margin": round(used, 2),
        "account_equity": round(equity, 2),
        "today_pnl": round(today_pnl, 2),
        "overall_pnl": round(realized_pnl + unrealized_pnl, 2),
        "realized_pnl": round(realized_pnl, 2),
        "unrealized_pnl": round(unrealized_pnl, 2),
        "estimated_charges": round(total_charges, 2),
        "capital_exposure": round(capital_exposure, 2),
        "open_positions": [_serialize_pos(p) for p in open_positions],
        "closed_positions": [_serialize_pos(p) for p in closed_positions[:100]],
        "holdings": [
            {
                "id": h.id,
                "trading_symbol": h.trading_symbol,
                "exchange": h.exchange,
                "quantity": h.quantity,
                "average_price": float(h.average_price),
                "last_price": float(h.last_price),
                "pnl": round((float(h.last_price) - float(h.average_price)) * h.quantity, 2),
                "is_simulated": h.is_simulated,
            }
            for h in holdings
        ],
    }


def get_trading_analytics(db: Session, user_id: int, execution_mode: str = "PAPER") -> dict[str, Any]:
    closed = (
        db.query(Position)
        .filter(Position.user_id == user_id, Position.execution_mode == execution_mode, Position.status == "CLOSED")
        .order_by(Position.closed_at.asc())
        .all()
    )
    execs = (
        db.query(Execution)
        .filter(Execution.user_id == user_id, Execution.execution_mode == execution_mode)
        .all()
    )

    daily_pnl: dict[str, float] = defaultdict(float)
    weekly_pnl: dict[str, float] = defaultdict(float)
    monthly_pnl: dict[str, float] = defaultdict(float)
    strategy_perf: dict[str, dict[str, Any]] = defaultdict(lambda: {"trades": 0, "wins": 0, "net_pnl": 0.0})
    instrument_perf: dict[str, dict[str, Any]] = defaultdict(lambda: {"trades": 0, "wins": 0, "net_pnl": 0.0})

    holding_seconds: list[float] = []
    pnls: list[float] = []
    peak = 0.0
    cum = 0.0
    max_dd = 0.0

    for p in closed:
        pnl = float(p.realized_pnl)
        pnls.append(pnl)
        cum += pnl
        peak = max(peak, cum)
        max_dd = max(max_dd, peak - cum)

        if p.closed_at:
            dt = to_ist(p.closed_at)
            daily_pnl[dt.strftime("%Y-%m-%d")] += pnl
            weekly_pnl[dt.strftime("%Y-W%W")] += pnl
            monthly_pnl[dt.strftime("%Y-%m")] += pnl
            if p.opened_at:
                holding_seconds.append(max(0.0, (dt - to_ist(p.opened_at)).total_seconds()))

        sp = strategy_perf[p.strategy_name]
        sp["trades"] += 1
        sp["net_pnl"] = round(sp["net_pnl"] + pnl, 2)
        if pnl > 0:
            sp["wins"] += 1

        ip = instrument_perf[p.trading_symbol]
        ip["trades"] += 1
        ip["net_pnl"] = round(ip["net_pnl"] + pnl, 2)
        if pnl > 0:
            ip["wins"] += 1

    total_slippage = sum(float(e.slippage_amount) for e in execs)
    total_charges = sum(float(e.charges) for e in execs)
    avg_hold_min = round((sum(holding_seconds) / len(holding_seconds)) / 60.0, 2) if holding_seconds else 0.0
    wins = [x for x in pnls if x > 0]
    losses = [x for x in pnls if x <= 0]

    return {
        "execution_mode": execution_mode,
        "is_simulated": execution_mode != "LIVE",
        "total_closed_trades": len(closed),
        "win_rate": round(len(wins) / len(closed) * 100.0, 2) if closed else 0.0,
        "net_realized_pnl": round(sum(pnls), 2),
        "avg_win": round(sum(wins) / len(wins), 2) if wins else 0.0,
        "avg_loss": round(sum(losses) / len(losses), 2) if losses else 0.0,
        "max_drawdown_amount": round(max_dd, 2),
        "avg_holding_minutes": avg_hold_min,
        "total_transaction_costs": round(total_charges, 2),
        "total_slippage": round(total_slippage, 2),
        "daily_pnl": [{"date": k, "pnl": round(v, 2)} for k, v in sorted(daily_pnl.items())],
        "weekly_pnl": [{"week": k, "pnl": round(v, 2)} for k, v in sorted(weekly_pnl.items())],
        "monthly_pnl": [{"month": k, "pnl": round(v, 2)} for k, v in sorted(monthly_pnl.items())],
        "strategy_performance": [
            {"strategy": k, "trades": v["trades"], "win_rate": round(v["wins"] / v["trades"] * 100.0, 1), "net_pnl": v["net_pnl"]}
            for k, v in strategy_perf.items()
        ],
        "instrument_performance": [
            {"symbol": k, "trades": v["trades"], "win_rate": round(v["wins"] / v["trades"] * 100.0, 1), "net_pnl": v["net_pnl"]}
            for k, v in instrument_perf.items()
        ],
    }


def analytics_to_csv(analytics: dict[str, Any], portfolio: dict[str, Any]) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["TradePulse Pro Performance Report", "Mode", analytics["execution_mode"]])
    w.writerow(["Net Realized PnL", analytics["net_realized_pnl"], "Win Rate %", analytics["win_rate"], "Total Charges", analytics["total_transaction_costs"]])
    w.writerow([])
    w.writerow(["Symbol", "Side", "Qty", "Entry", "Exit", "Realized PnL", "Strategy", "Opened At", "Closed At"])
    for p in portfolio.get("closed_positions", []):
        w.writerow([p["trading_symbol"], p["side"], p["quantity"], p["entry_price"], p["exit_price"], p["realized_pnl"], p["strategy_name"], p["opened_at"], p["closed_at"]])
    return buf.getvalue()


def analytics_to_pdf_bytes(analytics: dict[str, Any]) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph(f"TradePulse Pro — Analytics Report ({analytics['execution_mode']} Mode)", styles["Title"]),
        Spacer(1, 10),
    ]
    rows = [
        ["Total Closed Trades", str(analytics["total_closed_trades"]), "Win Rate", f"{analytics['win_rate']}%"],
        ["Net Realized P&L", f"INR {analytics['net_realized_pnl']:,.2f}", "Max Drawdown", f"INR {analytics['max_drawdown_amount']:,.2f}"],
        ["Total Charges", f"INR {analytics['total_transaction_costs']:,.2f}", "Total Slippage", f"INR {analytics['total_slippage']:,.2f}"],
        ["Avg Holding (min)", str(analytics["avg_holding_minutes"]), "Mode", analytics["execution_mode"]],
    ]
    tbl = Table(rows, colWidths=[120, 130, 120, 130])
    tbl.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, colors.grey), ("BACKGROUND", (0, 0), (-1, -1), colors.whitesmoke)]))
    elements.append(tbl)
    doc.build(elements)
    return buf.getvalue()
