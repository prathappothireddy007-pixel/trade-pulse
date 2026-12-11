import csv
import io
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_user_mode
from app.core.database import get_db
from app.core.market_hours import now_ist
from app.core.security import sanitize_text
from app.engines.portfolio_engine import (
    analytics_to_csv,
    analytics_to_pdf_bytes,
    get_portfolio_summary,
    get_trading_analytics,
)
from app.models.analytics import TradingJournal
from app.models.user import User

router = APIRouter(prefix="/api/portfolio", tags=["Portfolio, Analytics & Journal"])


@router.get("/summary")
def portfolio_summary(mode: Optional[str] = Query(None), current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = (mode or get_user_mode(db, current_user.id)).upper()
    effective = "LIVE" if m == "LIVE" else "PAPER"
    return get_portfolio_summary(db, current_user.id, effective)


@router.get("/analytics")
def trading_analytics(mode: Optional[str] = Query(None), current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = (mode or get_user_mode(db, current_user.id)).upper()
    effective = "LIVE" if m == "LIVE" else "PAPER"
    return get_trading_analytics(db, current_user.id, effective)


@router.get("/reports/export/csv")
def export_report_csv(mode: Optional[str] = Query(None), current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = (mode or get_user_mode(db, current_user.id)).upper()
    effective = "LIVE" if m == "LIVE" else "PAPER"
    analytics = get_trading_analytics(db, current_user.id, effective)
    portfolio = get_portfolio_summary(db, current_user.id, effective)
    return Response(
        content=analytics_to_csv(analytics, portfolio),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=tradepulse_report_{effective.lower()}.csv"},
    )


@router.get("/reports/export/pdf")
def export_report_pdf(mode: Optional[str] = Query(None), current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = (mode or get_user_mode(db, current_user.id)).upper()
    effective = "LIVE" if m == "LIVE" else "PAPER"
    analytics = get_trading_analytics(db, current_user.id, effective)
    return Response(
        content=analytics_to_pdf_bytes(analytics),
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=tradepulse_report_{effective.lower()}.pdf"},
    )


@router.get("/journal")
def list_journal(q: Optional[str] = None, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(TradingJournal).filter(TradingJournal.user_id == current_user.id).order_by(TradingJournal.id.desc()).all()
    if q:
        ql = q.strip().lower()
        rows = [
            r for r in rows
            if ql in r.trading_symbol.lower()
            or ql in r.strategy_name.lower()
            or ql in r.user_comments.lower()
            or ql in r.lessons_learned.lower()
        ]
    return [
        {
            "id": r.id,
            "position_id": r.position_id,
            "trade_date": r.trade_date,
            "trading_symbol": r.trading_symbol,
            "strategy_name": r.strategy_name,
            "execution_mode": r.execution_mode,
            "entry_price": float(r.entry_price),
            "exit_price": float(r.exit_price) if r.exit_price is not None else None,
            "pnl": float(r.pnl),
            "entry_reason": r.entry_reason,
            "exit_reason": r.exit_reason,
            "risk_settings_summary": r.risk_settings_summary,
            "user_comments": r.user_comments,
            "mistakes": r.mistakes,
            "lessons_learned": r.lessons_learned,
            "tags": r.tags_json,
        }
        for r in rows
    ]


class JournalCreateReq(BaseModel):
    trading_symbol: str
    strategy_name: str = "Manual"
    entry_price: float
    exit_price: Optional[float] = None
    pnl: float = 0.0
    entry_reason: str = ""
    exit_reason: str = ""
    user_comments: str = ""
    mistakes: str = ""
    lessons_learned: str = ""
    tags: list[str] = []


@router.post("/journal")
def create_journal_entry(req: JournalCreateReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = TradingJournal(
        user_id=current_user.id,
        trade_date=now_ist().strftime("%Y-%m-%d"),
        trading_symbol=sanitize_text(req.trading_symbol),
        strategy_name=sanitize_text(req.strategy_name),
        execution_mode="PAPER",
        entry_price=Decimal(str(req.entry_price)),
        exit_price=Decimal(str(req.exit_price)) if req.exit_price is not None else None,
        pnl=Decimal(str(req.pnl)),
        entry_reason=sanitize_text(req.entry_reason),
        exit_reason=sanitize_text(req.exit_reason),
        user_comments=sanitize_text(req.user_comments),
        mistakes=sanitize_text(req.mistakes),
        lessons_learned=sanitize_text(req.lessons_learned),
        tags_json=[sanitize_text(t) for t in req.tags],
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": row.id}


class JournalUpdateReq(BaseModel):
    user_comments: str = ""
    mistakes: str = ""
    lessons_learned: str = ""
    tags: list[str] = []


@router.put("/journal/{entry_id}")
def update_journal_entry(entry_id: int, req: JournalUpdateReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(TradingJournal).filter(TradingJournal.id == entry_id, TradingJournal.user_id == current_user.id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Journal entry not found.")
    row.user_comments = sanitize_text(req.user_comments)
    row.mistakes = sanitize_text(req.mistakes)
    row.lessons_learned = sanitize_text(req.lessons_learned)
    row.tags_json = [sanitize_text(t) for t in req.tags]
    db.commit()
    return {"status": "updated"}


@router.get("/journal/export/csv")
def export_journal_csv(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(TradingJournal).filter(TradingJournal.user_id == current_user.id).order_by(TradingJournal.id.desc()).all()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Date", "Symbol", "Strategy", "Mode", "Entry", "Exit", "PnL", "Entry Reason", "Exit Reason", "Comments", "Mistakes", "Lessons"])
    for r in rows:
        w.writerow([r.trade_date, r.trading_symbol, r.strategy_name, r.execution_mode, float(r.entry_price), float(r.exit_price or 0), float(r.pnl), r.entry_reason, r.exit_reason, r.user_comments, r.mistakes, r.lessons_learned])
    return Response(content=buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": "attachment; filename=trading_journal.csv"})
