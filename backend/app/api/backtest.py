from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.market_hours import to_ist
from app.engines.backtesting import backtest_to_csv, backtest_to_pdf_bytes, run_backtest
from app.engines.market_data import market_data_engine
from app.models.analytics import BacktestResult
from app.models.strategy import Strategy
from app.models.user import User

router = APIRouter(prefix="/api/backtest", tags=["Historical Backtesting"])


class BacktestReq(BaseModel):
    strategy_id: int
    trading_symbol: str = "NIFTY 50"
    interval: str = "5m"
    starting_capital: float = Field(default=500000.0, ge=10000.0)
    quantity: int = Field(default=75, ge=1)
    slippage_bps: float = Field(default=5.0, ge=0.0, le=100.0)
    brokerage_per_order: float = Field(default=20.0, ge=0.0)
    stop_loss_pct: float = Field(default=1.5, ge=0.1, le=50.0)
    target_pct: float = Field(default=3.0, ge=0.1, le=100.0)
    walk_forward_split: float = Field(default=0.7, ge=0.5, le=0.9)


@router.get("/data-info")
def backtest_data_info(
    symbol: str = Query("NIFTY 50"),
    interval: str = Query("5m"),
    db: Session = Depends(get_db),
):
    candles = market_data_engine.get_candles(db, symbol, interval, limit=500)
    days = len({c["start_time"][:10] for c in candles})
    return {
        "trading_symbol": symbol,
        "interval": interval,
        "data_bars": len(candles),
        "data_days": days,
        "start_date": candles[0]["start_time"][:10] if candles else None,
        "end_date": candles[-1]["start_time"][:10] if candles else None,
    }


@router.post("/run")
def execute_backtest(req: BacktestReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    strat = db.query(Strategy).filter(Strategy.id == req.strategy_id, Strategy.user_id == current_user.id).first()
    if not strat:
        raise HTTPException(status_code=404, detail="Strategy not found.")

    candles = market_data_engine.get_candles(db, req.trading_symbol, req.interval, limit=500)
    conds = [
        {
            "group_type": c.group_type,
            "logic_operator": c.logic_operator,
            "left_operand_json": c.left_operand_json,
            "operator": c.operator,
            "right_operand_json": c.right_operand_json,
        }
        for c in strat.conditions
    ]
    try:
        res = run_backtest(
            candles=candles,
            strategy_name=strat.name,
            trade_direction=strat.trade_direction,
            conditions=conds,
            starting_capital=req.starting_capital,
            quantity=req.quantity,
            slippage_bps=req.slippage_bps,
            brokerage_per_order=req.brokerage_per_order,
            stop_loss_pct=req.stop_loss_pct,
            target_pct=req.target_pct,
            walk_forward_split=req.walk_forward_split,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    row = BacktestResult(
        user_id=current_user.id,
        strategy_id=strat.id,
        strategy_name=strat.name,
        trading_symbol=req.trading_symbol,
        interval=req.interval,
        start_date=res["start_date"],
        end_date=res["end_date"],
        starting_capital=Decimal(str(res["starting_capital"])),
        ending_capital=Decimal(str(res["ending_capital"])),
        net_pnl=Decimal(str(res["net_pnl"])),
        return_pct=Decimal(str(res["return_pct"])),
        total_trades=res["total_trades"],
        winning_trades=res["winning_trades"],
        losing_trades=res["losing_trades"],
        win_rate=Decimal(str(res["win_rate"])),
        profit_factor=Decimal(str(res["profit_factor"] or 0)),
        max_drawdown_pct=Decimal(str(res["max_drawdown_pct"])),
        metrics_json=res,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": row.id, **res}


@router.get("/history")
def backtest_history(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(BacktestResult).filter(BacktestResult.user_id == current_user.id).order_by(BacktestResult.created_at.desc()).limit(30).all()
    out = []
    for r in rows:
        metrics = r.metrics_json or {}
        out.append({
            "id": r.id,
            "strategy_name": r.strategy_name,
            "trading_symbol": r.trading_symbol,
            "interval": r.interval,
            "start_date": r.start_date,
            "end_date": r.end_date,
            "net_pnl": float(r.net_pnl),
            "return_pct": float(r.return_pct),
            "total_trades": r.total_trades,
            "win_rate": float(r.win_rate),
            "profit_factor": metrics.get("profit_factor"),
            "max_drawdown_pct": float(r.max_drawdown_pct),
            "data_days": metrics.get("data_days"),
            "data_bars": metrics.get("data_bars"),
            "sample_warning": metrics.get("sample_warning"),
            "created_at": to_ist(r.created_at).isoformat() if r.created_at else None,
            "metrics": metrics,
        })
    return out


@router.get("/{backtest_id}/export/csv")
def export_csv(backtest_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    r = db.query(BacktestResult).filter(BacktestResult.id == backtest_id, BacktestResult.user_id == current_user.id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Backtest not found.")
    csv_data = backtest_to_csv(r.metrics_json)
    return Response(content=csv_data, media_type="text/csv", headers={"Content-Disposition": f"attachment; filename=backtest_{r.id}.csv"})


@router.get("/{backtest_id}/export/pdf")
def export_pdf(backtest_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    r = db.query(BacktestResult).filter(BacktestResult.id == backtest_id, BacktestResult.user_id == current_user.id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Backtest not found.")
    pdf_bytes = backtest_to_pdf_bytes(r.metrics_json)
    return Response(content=pdf_bytes, media_type="application/pdf", headers={"Content-Disposition": f"attachment; filename=backtest_{r.id}.pdf"})
