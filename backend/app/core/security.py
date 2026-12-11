import base64
from datetime import datetime, timedelta, timezone
import hashlib
import html
import json
from typing import Any, Optional

import bcrypt
from cryptography.fernet import Fernet, InvalidToken
import jwt

from app.core.config import get_settings

settings = get_settings()


def hash_password(password: str) -> str:
    if len(password.encode("utf-8")) > 72:
        password = hashlib.sha256(password.encode("utf-8")).hexdigest()
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    if len(password.encode("utf-8")) > 72:
        password = hashlib.sha256(password.encode("utf-8")).hexdigest()
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def create_access_token(subject: str, extra: Optional[dict[str, Any]] = None, expires_minutes: Optional[int] = None) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=expires_minutes or settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload: dict[str, Any] = {
        "sub": subject,
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    if extra:
        payload.update(extra)
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> Optional[dict[str, Any]]:
    try:
        return jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except jwt.PyJWTError:
        return None


class SecretVault:
    """Fernet-based symmetric encryption for sensitive credentials (broker API keys, Telegram tokens)."""

    def __init__(self, master_key: Optional[str] = None):
        raw = (master_key or settings.ENCRYPTION_KEY).encode("utf-8")
        digest = hashlib.sha256(raw).digest()
        self._fernet = Fernet(base64.urlsafe_b64encode(digest))

    def encrypt_str(self, plaintext: str) -> str:
        if not plaintext:
            return ""
        return self._fernet.encrypt(plaintext.encode("utf-8")).decode("utf-8")

    def decrypt_str(self, ciphertext: str) -> str:
        if not ciphertext:
            return ""
        try:
            return self._fernet.decrypt(ciphertext.encode("utf-8")).decode("utf-8")
        except InvalidToken:
            return ""

    def encrypt_json(self, data: dict[str, Any]) -> str:
        return self.encrypt_str(json.dumps(data))

    def decrypt_json(self, ciphertext: str) -> dict[str, Any]:
        raw = self.decrypt_str(ciphertext)
        if not raw:
            return {}
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return {}


def mask_secret(value: Optional[str]) -> str:
    if not value:
        return ""
    if len(value) <= 6:
        return "*" * len(value)
    return f"{value[:3]}{'*' * (len(value) - 6)}{value[-3:]}"


def sanitize_text(value: Optional[str]) -> str:
    if value is None:
        return ""
    return html.escape(value.strip(), quote=True)
