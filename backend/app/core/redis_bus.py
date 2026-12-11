import asyncio
from collections import defaultdict
import json
from typing import Any, AsyncGenerator, Optional

from app.core.config import get_settings

settings = get_settings()


class MessageBus:
    """
    Real-time pub/sub message bus.
    Uses Redis when REDIS_URL is configured and reachable, otherwise uses an async in-process broadcast bus.
    """

    def __init__(self) -> None:
        self._channels: dict[str, set[asyncio.Queue]] = defaultdict(set)
        self._cache: dict[str, Any] = {}
        self._redis = None
        self._redis_checked = False

    async def _ensure_redis(self):
        if self._redis_checked:
            return self._redis
        self._redis_checked = True
        if settings.REDIS_URL:
            try:
                import redis.asyncio as aioredis
                client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
                await client.ping()
                self._redis = client
            except Exception:
                self._redis = None
        return self._redis

    async def publish(self, channel: str, payload: dict[str, Any]) -> None:
        message = json.dumps(payload, default=str)
        r = await self._ensure_redis()
        if r is not None:
            try:
                await r.publish(channel, message)
            except Exception:
                pass
        for queue in list(self._channels.get(channel, set())):
            try:
                queue.put_nowait(payload)
            except asyncio.QueueFull:
                try:
                    queue.get_nowait()
                    queue.put_nowait(payload)
                except Exception:
                    pass

    async def subscribe(self, channel: str) -> AsyncGenerator[dict[str, Any], None]:
        queue: asyncio.Queue = asyncio.Queue(maxsize=256)
        self._channels[channel].add(queue)
        try:
            while True:
                item = await queue.get()
                yield item
        finally:
            self._channels[channel].discard(queue)

    async def set_cache(self, key: str, value: Any, ttl_seconds: int = 300) -> None:
        self._cache[key] = value
        r = await self._ensure_redis()
        if r is not None:
            try:
                await r.set(key, json.dumps(value, default=str), ex=ttl_seconds)
            except Exception:
                pass

    async def get_cache(self, key: str) -> Optional[Any]:
        r = await self._ensure_redis()
        if r is not None:
            try:
                raw = await r.get(key)
                if raw is not None:
                    return json.loads(raw)
            except Exception:
                pass
        return self._cache.get(key)

    @property
    def backend_name(self) -> str:
        return "redis" if self._redis is not None else "in_memory"


bus = MessageBus()
