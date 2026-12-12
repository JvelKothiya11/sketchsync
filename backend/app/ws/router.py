import json
import uuid

import jwt
from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.core.database import get_session_maker
from app.core.security import decode_access_token
from app.models.board import BoardMember, BoardRole
from app.models.user import User
from app.ws.room_manager import (
    MSG_AWARENESS,
    MSG_UPDATE,
    RoomConnection,
    room_manager,
)

router = APIRouter(tags=["ws"])

MAX_WS_MESSAGE_BYTES = 256 * 1024


@router.websocket("/ws/boards/{board_id}")
async def board_websocket(
    websocket: WebSocket,
    board_id: uuid.UUID,
    token: str | None = Query(default=None),
    session_maker: async_sessionmaker[AsyncSession] = Depends(get_session_maker),
) -> None:
    await websocket.accept()

    origin = websocket.headers.get("origin")
    if origin is not None and origin.rstrip("/") not in settings.allowed_origins:
        await websocket.close(code=4403, reason="Origin not allowed")
        return

    if not token:
        await websocket.close(code=4401, reason="Missing token")
        return

    try:
        user_id = decode_access_token(token)
    except (jwt.PyJWTError, ValueError):
        await websocket.close(code=4401, reason="Invalid token")
        return

    async with session_maker() as db:
        user = await db.get(User, user_id)
        if user is None:
            await websocket.close(code=4401, reason="User not found")
            return

        role = await db.scalar(
            select(BoardMember.role).where(
                BoardMember.board_id == board_id,
                BoardMember.user_id == user.id,
            )
        )
        if role is None:
            await websocket.close(code=4403, reason="No access to board")
            return

    conn = RoomConnection(
        websocket=websocket,
        user_id=user.id,
        display_name=user.display_name,
        role=role,
    )
    sync_frame = await room_manager.connect(board_id, conn, session_maker)
    await websocket.send_bytes(sync_frame)

    try:
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break

            text_data = message.get("text")
            if text_data is not None:
                try:
                    payload = json.loads(text_data)
                except json.JSONDecodeError:
                    continue
                if isinstance(payload, dict) and payload.get("type") == "ping":
                    await websocket.send_json({"type": "pong"})
                continue

            raw_bytes = message.get("bytes")
            if not raw_bytes or len(raw_bytes) > MAX_WS_MESSAGE_BYTES:
                continue

            msg_type, payload_bytes = raw_bytes[0], raw_bytes[1:]
            if msg_type == MSG_UPDATE:
                if conn.role == BoardRole.VIEWER:
                    continue
                if room_manager.apply_update(board_id, payload_bytes, session_maker):
                    await room_manager.broadcast_and_publish(board_id, raw_bytes, exclude=websocket)
            elif msg_type == MSG_AWARENESS:
                await room_manager.broadcast_and_publish(board_id, raw_bytes, exclude=websocket)
    except WebSocketDisconnect:
        pass
    finally:
        await room_manager.disconnect(board_id, conn, session_maker)