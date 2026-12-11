from functools import lru_cache
import os
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_database_url() -> str:
    if os.getenv("VERCEL"):
        return "sqlite:////tmp/tradepulse.db"
    return "sqlite:///./tradepulse.db"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "TradePulse Pro"
    APP_VERSION: str = "1.0.0"
    ENVIRONMENT: str = "development"  # development | production | test
    DEBUG: bool = False

    # Database: PostgreSQL in Docker/prod, SQLite fallback (/tmp on Vercel, local file on Windows)
    DATABASE_URL: str = _default_database_url()

    # Redis (optional; falls back to in-memory bus if unavailable)
    REDIS_URL: str = ""

    # Security & Secrets
    JWT_SECRET_KEY: str = "dev-tradepulse-change-in-production-9f8e7d6c5b4a"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720  # 12 hours
    ENCRYPTION_KEY: str = "dev-tradepulse-fernet-key-change-in-production"

    # CORS
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"

    # Trading Safety Defaults
    DEFAULT_TRADING_MODE: str = "PAPER"  # Always PAPER by default
    ALLOW_LIVE_TRADING: bool = False
    MARKET_DATA_STALE_SECONDS: int = 30
    DEFAULT_PAPER_BALANCE: float = 1000000.0  # INR 10,00,000

    # Market Replay / Data Provider
    DATA_PROVIDER: str = "HISTORICAL_REPLAY"
    REPLAY_TICK_INTERVAL_SECONDS: float = 1.5
    TIMEZONE: str = "Asia/Kolkata"

    # Rate limiting
    RATE_LIMIT_REQUESTS_PER_MINUTE: int = 180

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
