from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.engines.options_engine import calculate_option_payoff, get_option_chain, select_smart_option_contract

router = APIRouter(prefix="/api/options", tags=["Options Chain & Analysis"])


@router.get("/chain")
def option_chain(
    underlying: str = Query("NIFTY 50"),
    expiry: Optional[str] = Query(None),
    strikes: int = Query(8, ge=3, le=20),
    filter_type: str = Query("ALL"),
    db: Session = Depends(get_db),
):
    exp_date = date.fromisoformat(expiry) if expiry else None
    return get_option_chain(
        db=db,
        underlying_symbol=underlying,
        expiry_date=exp_date,
        strikes_around_atm=strikes,
        moneyness_filter=filter_type.upper(),
    )


class PayoffReq(BaseModel):
    spot_price: float
    legs: list[dict]


@router.post("/payoff")
def option_payoff(req: PayoffReq):
    return calculate_option_payoff(req.legs, req.spot_price)


class ContractSelectReq(BaseModel):
    underlying_symbol: str = "NIFTY 50"
    option_type: str = "CE"
    moneyness_pref: str = "ATM"
    strike_distance: int = 0
    min_premium: float = 10.0
    max_premium: float = 1500.0
    min_volume: int = 100
    min_oi: int = 500
    max_spread_pct: float = 2.5
    min_days_to_expiry: int = 0


@router.post("/select-contract")
def smart_contract_select(req: ContractSelectReq, db: Session = Depends(get_db)):
    return select_smart_option_contract(
        db=db,
        underlying_symbol=req.underlying_symbol,
        option_type=req.option_type,
        moneyness_pref=req.moneyness_pref,
        strike_distance=req.strike_distance,
        min_premium=req.min_premium,
        max_premium=req.max_premium,
        min_volume=req.min_volume,
        min_oi=req.min_oi,
        max_spread_pct=req.max_spread_pct,
        min_days_to_expiry=req.min_days_to_expiry,
    )
