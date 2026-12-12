from functools import lru_cache
import os
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_database_url() -> str:
    if os.getenv("VERCEL"):
        return ""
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

    # Database: PostgreSQL required on Vercel / prod; SQLite allowed for local Windows dev
    DATABASE_URL: str = Field(default_factory=_default_database_url)

    def model_post_init(self, __context) -> None:
        if self.DATABASE_URL.startswith("postgres://"):
            self.DATABASE_URL = "postgresql+psycopg://" + self.DATABASE_URL[len("postgres://"):]
        elif self.DATABASE_URL.startswith("postgresql://"):
            self.DATABASE_URL = "postgresql+psycopg://" + self.DATABASE_URL[len("postgresql://"):]

    # Redis (optional; falls back to in-memory bus if unavailable)
    REDIS_URL: str = ""

    # Security & Secrets (required, no fallback)
    JWT_SECRET_KEY: str
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720  # 12 hours
    ENCRYPTION_KEY: str

    # Cron & Admin Bootstrap protection
    CRON_SECRET: str = ""
    ADMIN_USERNAME: str = ""
    ADMIN_EMAIL: str = ""
    ADMIN_PASSWORD: str = ""
    ADMIN_BOOTSTRAP_SECRET: str = ""

    # Native Consumer Authentication (Google OAuth2 & Optional SMTP Email Verification)
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""

    # CORS (includes Capacitor Android/iOS native WebView origins)
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,https://localhost,http://localhost,capacitor://localhost"

    # Trading Safety Defaults
    DEFAULT_TRADING_MODE: str = "PAPER"  # Always PAPER by default
    ALLOW_LIVE_TRADING: bool = False
    MARKET_DATA_STALE_SECONDS: int = 30
    DEFAULT_PAPER_BALANCE: float = 1000000.0  # INR 10,00,000

    # Static Outbound IP & Persistent Backend Enforcement (for SEBI / Upstox Static IP)
    BROKER_OUTBOUND_PROXY_URL: str = ""
    EXPECTED_STATIC_OUTBOUND_IP: str = ""
    SECONDARY_STATIC_OUTBOUND_IP: str = ""
    ENFORCE_STATIC_IP_HOST: bool = True

    # Market Replay / Data Provider
    DATA_PROVIDER: str = "HISTORICAL_REPLAY"
    REPLAY_TICK_INTERVAL_SECONDS: float = 1.5
    TIMEZONE: str = "Asia/Kolkata"

    # Rate limiting (auth endpoints)
    RATE_LIMIT_REQUESTS_PER_MINUTE: int = 10

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
