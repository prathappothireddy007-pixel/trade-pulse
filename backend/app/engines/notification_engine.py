from datetime import timedelta
from typing import Any, Optional

import httpx
from sqlalchemy.orm import Session

from app.core.market_hours import now_ist
from app.core.redis_bus import bus
from app.core.security import SecretVault
from app.models.analytics import Alert
from app.models.user import UserPreference


class NotificationEngine:
    """
    Handles in-app alerts, WebSocket push, deduplication, and optional Telegram notifications.
    Never exposes messaging credentials or treats alerts as confirmed order executions.
    """

    def __init__(self) -> None:
        self._vault = SecretVault()

    async def emit_alert(
        self,
        db: Session,
        user_id: int,
        category: str,
        severity: str,
        title: str,
        message: str,
        trading_symbol: Optional[str] = None,
        execution_mode: str = "PAPER",
        dedup_key: Optional[str] = None,
        metadata: Optional[dict[str, Any]] = None,
    ) -> Optional[Alert]:
        if dedup_key:
            cutoff = now_ist() - timedelta(minutes=2)
            dup = (
                db.query(Alert)
                .filter(Alert.user_id == user_id, Alert.dedup_key == dedup_key, Alert.created_at >= cutoff)
                .first()
            )
            if dup:
                return None

        alert = Alert(
            user_id=user_id,
            category=category,
            severity=severity,
            title=title,
            message=message,
            trading_symbol=trading_symbol,
            execution_mode=execution_mode,
            dedup_key=dedup_key,
            metadata_json=metadata or {},
        )
        db.add(alert)
        db.commit()
        db.refresh(alert)

        payload = {
            "type": "ALERT",
            "data": {
                "id": alert.id,
                "category": alert.category,
                "severity": alert.severity,
                "title": alert.title,
                "message": alert.message,
                "trading_symbol": alert.trading_symbol,
                "execution_mode": alert.execution_mode,
                "created_at": alert.created_at.isoformat() if alert.created_at else now_ist().isoformat(),
            },
        }
        await bus.publish("alerts", payload)

        # Optional Telegram delivery if user explicitly configured & enabled it
        pref = db.query(UserPreference).filter(UserPreference.user_id == user_id).first()
        if pref and pref.notification_preferences_json.get("telegram_enabled"):
            enc_token = pref.notification_preferences_json.get("telegram_bot_token_enc", "")
            chat_id = pref.notification_preferences_json.get("telegram_chat_id", "")
            token = self._vault.decrypt_str(enc_token)
            if token and chat_id:
                try:
                    async with httpx.AsyncClient(timeout=4.0) as client:
                        await client.post(
                            f"https://api.telegram.org/bot{token}/sendMessage",
                            json={"chat_id": chat_id, "text": f"[{execution_mode}] {title}\n{message}"},
                        )
                except Exception:
                    pass

        return alert


notification_engine = NotificationEngine()
