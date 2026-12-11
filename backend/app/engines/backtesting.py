import csv
import io
from typing import Any, Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.engines.indicators import candles_to_df
from app.engines.strategy_engine import evaluate_conditions_at_index


def run_backtest(
    candles: list[dict],
    strategy_name: str,
    trade_direction: str,
    conditions: list[dict],
    starting_capital: float = 500000.0,
    quantity: int = 75,
    slippage_bps: float = 5.0,
    brokerage_per_order: float = 20.0,
    stop_loss_pct: float = 1.5,
    target_pct: float = 3.0,
    walk_forward_split: float = 0.7,
    option_delta_proxy: float = 1.0,  # 1.0 for underlying/futures; ~0.5 for ATM option proxy with explicit disclosure
) -> dict[str, Any]:
    """
    Deterministic bar-by-bar historical backtester with strict no-look-ahead bias:
    - Conditions are evaluated on completed candle `i` using data [0..i] only.
    - Orders fill at candle `i+1` open price + slippage (never using future close of bar i+1).
    - Stop-loss / Target checked against bar `i` High/Low after entry.
    """
    if len(candles) < 30:
        raise ValueError("At least 30 historical candles are required for a meaningful backtest.")

    df = candles_to_df(candles)
    entry_conds = [c for c in conditions if c.get("group_type", "ENTRY") == "ENTRY"]
    exit_conds = [c for c in conditions if c.get("group_type") == "EXIT"]
    ind_cache: dict[str, list[Optional[float]]] = {}

    capital = float(starting_capital)
    peak_capital = capital
    max_dd_pct = 0.0
    trades: list[dict] = []
    equity_curve: list[dict] = []
    monthly_pnl: dict[str, float] = {}

    in_pos = False
    pos_side = "LONG"
    entry_px = 0.0
    entry_time = ""
    sl_px = 0.0
    tgt_px = 0.0
    pending_entry: Optional[str] = None  # Signal generated at i close -> fill at i+1 open
    pending_exit_reason: Optional[str] = None

    split_idx = int(len(candles) * walk_forward_split)
    in_sample_pnl = 0.0
    out_of_sample_pnl = 0.0

    for i in range(2, len(candles)):
        bar = candles[i]
        o = float(bar["open"])
        h = float(bar["high"])
        l = float(bar["low"])
        cl = float(bar["close"])
        ts = bar["start_time"]

        # 1. Execute pending signal from PREVIOUS completed bar (i-1) at CURRENT bar open (no look-ahead!)
        if pending_entry and not in_pos:
            slip = o * (slippage_bps / 10000.0)
            entry_px = round(o + slip, 2) if pending_entry == "LONG" else round(o - slip, 2)
            pos_side = pending_entry
            entry_time = ts
            if pos_side == "LONG":
                sl_px = round(entry_px * (1.0 - stop_loss_pct / 100.0), 2)
                tgt_px = round(entry_px * (1.0 + target_pct / 100.0), 2)
            else:
                sl_px = round(entry_px * (1.0 + stop_loss_pct / 100.0), 2)
                tgt_px = round(entry_px * (1.0 - target_pct / 100.0), 2)
            in_pos = True
            pending_entry = None

        elif pending_exit_reason and in_pos:
            slip = o * (slippage_bps / 10000.0)
            exit_px = round(o - slip, 2) if pos_side == "LONG" else round(o + slip, 2)
            raw_diff = (exit_px - entry_px) if pos_side == "LONG" else (entry_px - exit_px)
            pnl = (raw_diff * quantity * option_delta_proxy) - (2.0 * brokerage_per_order)
            capital += pnl
            in_pos = False
            trades.append({
                "entry_time": entry_time,
                "exit_time": ts,
                "side": pos_side,
                "entry_price": entry_px,
                "exit_price": exit_px,
                "quantity": quantity,
                "pnl": round(pnl, 2),
                "exit_reason": pending_exit_reason,
                "sample": "IN_SAMPLE" if i <= split_idx else "OUT_OF_SAMPLE",
            })
            if i <= split_idx:
                in_sample_pnl += pnl
            else:
                out_of_sample_pnl += pnl
            month_key = ts[:7]
            monthly_pnl[month_key] = round(monthly_pnl.get(month_key, 0.0) + pnl, 2)
            pending_exit_reason = None

        # 2. Check intrabar SL / Target on active position (conservative: check SL before Target)
        if in_pos:
            exit_hit_px: Optional[float] = None
            hit_reason = ""
            if pos_side == "LONG":
                if l <= sl_px:
                    exit_hit_px = min(o, sl_px)  # account for gap-down open
                    hit_reason = "Stop-Loss Hit"
                elif h >= tgt_px:
                    exit_hit_px = max(o, tgt_px)
                    hit_reason = "Target Hit"
            else:
                if h >= sl_px:
                    exit_hit_px = max(o, sl_px)
                    hit_reason = "Stop-Loss Hit"
                elif l <= tgt_px:
                    exit_hit_px = min(o, tgt_px)
                    hit_reason = "Target Hit"

            if exit_hit_px is not None:
                raw_diff = (exit_hit_px - entry_px) if pos_side == "LONG" else (entry_px - exit_hit_px)
                pnl = (raw_diff * quantity * option_delta_proxy) - (2.0 * brokerage_per_order)
                capital += pnl
                in_pos = False
                trades.append({
                    "entry_time": entry_time,
                    "exit_time": ts,
                    "side": pos_side,
                    "entry_price": entry_px,
                    "exit_price": round(exit_hit_px, 2),
                    "quantity": quantity,
                    "pnl": round(pnl, 2),
                    "exit_reason": hit_reason,
                    "sample": "IN_SAMPLE" if i <= split_idx else "OUT_OF_SAMPLE",
                })
                if i <= split_idx:
                    in_sample_pnl += pnl
                else:
                    out_of_sample_pnl += pnl
                month_key = ts[:7]
                monthly_pnl[month_key] = round(monthly_pnl.get(month_key, 0.0) + pnl, 2)

        # 3. Record equity & drawdown
        unrealized = 0.0
        if in_pos:
            raw_diff = (cl - entry_px) if pos_side == "LONG" else (entry_px - cl)
            unrealized = raw_diff * quantity * option_delta_proxy
        eq = capital + unrealized
        peak_capital = max(peak_capital, eq)
        dd_pct = ((peak_capital - eq) / peak_capital * 100.0) if peak_capital > 0 else 0.0
        max_dd_pct = max(max_dd_pct, dd_pct)
        equity_curve.append({
            "time": bar.get("time"),
            "start_time": ts,
            "equity": round(eq, 2),
            "drawdown_pct": round(-dd_pct, 2),
        })

        # 4. Evaluate strategy at bar `i` close for next bar `i+1` open
        if i < len(candles) - 1:
            if not in_pos and entry_conds:
                matched, _, _ = evaluate_conditions_at_index(df, entry_conds, i, ind_cache)
                if matched:
                    pending_entry = "SHORT" if trade_direction == "BUY_PE" else "LONG"
            elif in_pos and exit_conds:
                matched_exit, _, _ = evaluate_conditions_at_index(df, exit_conds, i, ind_cache)
                if matched_exit:
                    pending_exit_reason = "Strategy Exit Signal"

    # Close remaining open position at final candle close
    if in_pos:
        cl = float(candles[-1]["close"])
        raw_diff = (cl - entry_px) if pos_side == "LONG" else (entry_px - cl)
        pnl = (raw_diff * quantity * option_delta_proxy) - (2.0 * brokerage_per_order)
        capital += pnl
        trades.append({
            "entry_time": entry_time,
            "exit_time": candles[-1]["start_time"],
            "side": pos_side,
            "entry_price": entry_px,
            "exit_price": cl,
            "quantity": quantity,
            "pnl": round(pnl, 2),
            "exit_reason": "End of Backtest Window",
            "sample": "OUT_OF_SAMPLE",
        })

    wins = [t for t in trades if t["pnl"] > 0]
    losses = [t for t in trades if t["pnl"] <= 0]
    gross_profit = sum(t["pnl"] for t in wins)
    gross_loss = abs(sum(t["pnl"] for t in losses))
    net_pnl = capital - starting_capital
    win_rate = (len(wins) / len(trades) * 100.0) if trades else 0.0
    profit_factor = round(gross_profit / gross_loss, 2) if gross_loss > 0 else None
    avg_trade = (net_pnl / len(trades)) if trades else 0.0

    distinct_days = len({c["start_time"][:10] for c in candles})
    data_bars = len(candles)
    sample_warning = None
    if len(trades) < 20 or distinct_days < 10:
        sample_warning = (
            f"Limited sample ({len(trades)} trades across {distinct_days} trading days / {data_bars} bars): "
            "this result is not statistically meaningful."
        )

    max_consec_wins = 0
    max_consec_losses = 0
    cw = cl_cnt = 0
    for t in trades:
        if t["pnl"] > 0:
            cw += 1
            cl_cnt = 0
            max_consec_wins = max(max_consec_wins, cw)
        else:
            cl_cnt += 1
            cw = 0
            max_consec_losses = max(max_consec_losses, cl_cnt)

    return {
        "strategy_name": strategy_name,
        "trading_symbol": candles[0]["trading_symbol"],
        "interval": candles[0]["interval"],
        "start_date": candles[0]["start_time"][:10],
        "end_date": candles[-1]["start_time"][:10],
        "starting_capital": round(starting_capital, 2),
        "ending_capital": round(capital, 2),
        "net_pnl": round(net_pnl, 2),
        "return_pct": round(net_pnl / starting_capital * 100.0, 2),
        "total_trades": len(trades),
        "winning_trades": len(wins),
        "losing_trades": len(losses),
        "win_rate": round(win_rate, 2),
        "gross_profit": round(gross_profit, 2),
        "gross_loss": round(gross_loss, 2),
        "avg_trade_pnl": round(avg_trade, 2),
        "profit_factor": profit_factor,
        "max_drawdown_pct": round(max_dd_pct, 2),
        "data_days": distinct_days,
        "data_bars": data_bars,
        "sample_warning": sample_warning,
        "max_consecutive_wins": max_consec_wins,
        "max_consecutive_losses": max_consec_losses,
        "walk_forward": {
            "split_ratio": walk_forward_split,
            "in_sample_pnl": round(in_sample_pnl, 2),
            "out_of_sample_pnl": round(out_of_sample_pnl, 2),
        },
        "monthly_performance": [{"month": k, "pnl": v} for k, v in sorted(monthly_pnl.items())],
        "equity_curve": equity_curve,
        "trades": trades,
        "disclaimer": (
            "Historical backtest results are simulated using past bar data with assumed slippage/brokerage "
            "and do NOT guarantee future returns. Look-ahead bias is prevented by filling signals on the next bar's open. "
            "Where historical option tick chains are unavailable, underlying bar backtests disclose that limitation explicitly."
        ),
    }


def backtest_to_csv(result: dict[str, Any]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Strategy", result["strategy_name"], "Symbol", result["trading_symbol"], "Net PnL", result["net_pnl"], "Win Rate %", result["win_rate"], "Max DD %", result["max_drawdown_pct"]])
    writer.writerow([])
    writer.writerow(["Entry Time", "Exit Time", "Side", "Entry Price", "Exit Price", "Qty", "Net PnL", "Exit Reason", "Sample"])
    for t in result.get("trades", []):
        writer.writerow([t["entry_time"], t["exit_time"], t["side"], t["entry_price"], t["exit_price"], t["quantity"], t["pnl"], t["exit_reason"], t["sample"]])
    return buf.getvalue()


def backtest_to_pdf_bytes(result: dict[str, Any]) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph(f"TradePulse Pro — Backtest Report: {result['strategy_name']}", styles["Title"]),
        Spacer(1, 8),
        Paragraph(f"Instrument: {result['trading_symbol']} | Interval: {result['interval']} | Window: {result['start_date']} to {result['end_date']}", styles["Normal"]),
        Spacer(1, 8),
    ]
    summary_data = [
        ["Starting Capital", f"INR {result['starting_capital']:,.2f}", "Ending Capital", f"INR {result['ending_capital']:,.2f}"],
        ["Net P&L", f"INR {result['net_pnl']:,.2f}", "Return %", f"{result['return_pct']}%"],
        ["Total Trades", str(result["total_trades"]), "Win Rate", f"{result['win_rate']}%"],
        ["Profit Factor", str(result["profit_factor"]), "Max Drawdown", f"{result['max_drawdown_pct']}%"],
    ]
    t = Table(summary_data, colWidths=[110, 140, 110, 140])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.whitesmoke),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
        ("FONTNAME", (0, 0), (-1, -1), "Helvetica"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
    ]))
    elements.append(t)
    elements.append(Spacer(1, 12))
    elements.append(Paragraph(result.get("disclaimer", ""), styles["Italic"]))
    doc.build(elements)
    return buf.getvalue()
