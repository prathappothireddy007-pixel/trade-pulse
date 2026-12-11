import asyncio
import json
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core.redis_bus import bus

router = APIRouter(tags=["WebSockets"])


@router.websocket("/ws/stream")
async def websocket_stream(websocket: WebSocket):
    await websocket.accept()
    tasks = []

    async def _forward(channel: str):
        async for msg in bus.subscribe(channel):
            await websocket.send_text(json.dumps(msg, default=str))

    try:
        tasks = [
            asyncio.create_task(_forward("market")),
            asyncio.create_task(_forward("alerts")),
            asyncio.create_task(_forward("trading")),
            asyncio.create_task(_forward("health")),
        ]
        while True:
            # Handle client ping/heartbeat messages
            raw = await websocket.receive_text()
            if raw == "ping":
                await websocket.send_text(json.dumps({"type": "PONG"}))
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        for t in tasks:
            t.cancel()
