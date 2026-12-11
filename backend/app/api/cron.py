from typing import Optional
from fastapi import APIRouter, Header, HTTPException

from app.core.config import get_settings
from app.cron import run_tick

router = APIRouter(prefix="/api/cron", tags=["Scheduled Automation"])
settings = get_settings()


@router.api_route("/tick", methods=["GET", "POST"])
async def cron_tick(
    authorization: Optional[str] = Header(default=None),
    x_cron_secret: Optional[str] = Header(default=None),
):
    expected = settings.CRON_SECRET
    if not expected:
        raise HTTPException(status_code=503, detail="CRON_SECRET is not configured on the server.")

    bearer = authorization.replace("Bearer ", "").strip() if authorization and authorization.startswith("Bearer ") else ""
    provided = x_cron_secret or bearer
    if provided != expected:
        raise HTTPException(status_code=401, detail="Invalid CRON_SECRET.")

    return await run_tick()
