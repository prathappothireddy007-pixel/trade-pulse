from contextlib import asynccontextmanager
import logging
import os
import time

from alembic import command
from alembic.config import Config as AlembicConfig
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from sqlalchemy.exc import OperationalError

from app.api import (
    admin,
    alerts,
    auth,
    backtest,
    brokers,
    cron,
    market,
    options,
    portfolio,
    risk,
    settings as settings_api,
    strategies,
    trading,
    ws,
)
from app.core.config import get_settings
from app.core.database import SessionLocal, init_db
from app.core.rate_limit import limiter
from app.core.secrets_check import validate_secrets
from app.engines.market_data import market_data_engine
from app.seed import seed_database
from app.workers.trading_worker import trading_worker

logger = logging.getLogger("tradepulse")
settings = get_settings()
IS_VERCEL = bool(os.getenv("VERCEL"))


def run_alembic_upgrade() -> None:
    backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ini_path = os.path.join(backend_dir, "alembic.ini")
    alembic_dir = os.path.join(backend_dir, "alembic")
    cfg = AlembicConfig(ini_path)
    cfg.set_main_option("script_location", alembic_dir)
    cfg.set_main_option("sqlalchemy.url", settings.DATABASE_URL.replace("%", "%%"))
    command.upgrade(cfg, "head")


def _run_startup_db_step(fn, label: str, attempts: int = 3) -> None:
    last_exc = None
    for idx in range(attempts):
        try:
            fn()
            return
        except OperationalError as exc:
            last_exc = exc
            logger.warning("%s transient DB error (attempt %d/%d): %s", label, idx + 1, attempts, exc)
            if idx + 1 < attempts:
                time.sleep(1.0 * (idx + 1))
    if last_exc is not None:
        raise last_exc


@asynccontextmanager
async def lifespan(app: FastAPI):
    if IS_VERCEL and not settings.DATABASE_URL:
        raise RuntimeError("DATABASE_URL is required on Vercel.")

    if settings.ENVIRONMENT != "development":
        secret_errors = validate_secrets(settings.JWT_SECRET_KEY, settings.ENCRYPTION_KEY)
        if secret_errors:
            raise RuntimeError("Security configuration error: " + "; ".join(secret_errors))

    if settings.ENVIRONMENT != "test":
        try:
            _run_startup_db_step(run_alembic_upgrade, "alembic upgrade head")
        except Exception as exc:
            logger.error("Database migration (alembic upgrade head) failed: %s", exc)
            raise
    else:
        init_db()

    def _seed_and_warm():
        db = SessionLocal()
        try:
            seed_database(db)
            auth.cleanup_expired_demo_users(db)
            market_data_engine.load_initial_quotes_from_db(db)
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    try:
        _run_startup_db_step(_seed_and_warm, "seed_and_warm")
    except Exception as exc:
        logger.exception("Startup seed/warm failed (continuing safely): %s", exc)

    if settings.ENVIRONMENT != "test" and not IS_VERCEL:
        trading_worker.start()
    yield
    if not IS_VERCEL:
        await trading_worker.stop()


is_prod = settings.ENVIRONMENT == "production"

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Intelligent Indian Stock Market & Automated Options Trading Platform",
    docs_url=None if is_prod else "/api/docs",
    redoc_url=None if is_prod else "/api/redoc",
    openapi_url=None if is_prod else "/api/openapi.json",
    lifespan=lifespan,
)

app.state.limiter = limiter


@app.exception_handler(RateLimitExceeded)
async def rate_limit_handler(request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=429,
        content={"detail": f"Rate limit exceeded ({exc.detail}). Please wait before retrying."},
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
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    headers = {}
    origin = request.headers.get("origin")
    if origin and origin in settings.cors_origin_list:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error occurred."},
        headers=headers,
    )


app.include_router(auth.router)
app.include_router(admin.router)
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
app.include_router(cron.router)
app.include_router(ws.router)


@app.get("/api/healthz")
def healthz():
    return {"status": "ok", "app": settings.APP_NAME, "version": settings.APP_VERSION}
