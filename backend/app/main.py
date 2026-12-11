from contextlib import asynccontextmanager
import os
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import alerts, auth, backtest, brokers, market, options, portfolio, risk, settings as settings_api, strategies, trading, ws
from app.core.config import get_settings
from app.core.database import SessionLocal, init_db
from app.engines.market_data import market_data_engine
from app.seed import seed_database
from app.workers.trading_worker import trading_worker

settings = get_settings()
IS_VERCEL = bool(os.getenv("VERCEL"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    db = SessionLocal()
    try:
        seed_database(db)
        market_data_engine.load_initial_quotes_from_db(db)
    finally:
        db.close()

    if settings.ENVIRONMENT != "test" and not IS_VERCEL:
        trading_worker.start()
    yield
    if not IS_VERCEL:
        await trading_worker.stop()


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Intelligent Indian Stock Market & Automated Options Trading Platform",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    return JSONResponse(status_code=500, content={"detail": "Internal server error occurred."})


app.include_router(auth.router)
app.include_router(market.router)
app.include_router(options.router)
app.include_router(strategies.router)
app.include_router(trading.router)
app.include_router(risk.router)
app.include_router(backtest.router)
app.include_router(portfolio.router)
app.include_router(brokers.router)
app.include_router(alerts.router)
app.include_router(settings_api.router)
app.include_router(ws.router)


@app.get("/api/healthz")
def healthz():
    return {"status": "ok", "app": settings.APP_NAME, "version": settings.APP_VERSION}
