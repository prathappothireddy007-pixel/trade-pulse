from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.config import get_settings

settings = get_settings()

limiter = Limiter(key_func=get_remote_address)


def auth_rate_limit() -> str:
    return f"{settings.RATE_LIMIT_REQUESTS_PER_MINUTE}/minute"
