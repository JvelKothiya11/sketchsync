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
from app.ws.room_manager import RoomConnection, room_manager

router = APIRouter(tags=["ws"])

MAX_WS_MESSAGE_BYTES = 64 * 1024
EDIT_MESSAGE_TYPES = {"element:upsert", "element:delete"}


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
    room_manager.connect(board_id, conn)

    try:
        while True:
            raw = await websocket.receive_text()
            if len(raw.encode("utf-8")) > MAX_WS_MESSAGE_BYTES:
                continue

            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                continue

            if not isinstance(payload, dict):
                continue

            msg_type = payload.get("type")
            if msg_type == "ping":
                await websocket.send_json({"type": "pong"})
                continue

            if msg_type in EDIT_MESSAGE_TYPES:
                if conn.role == BoardRole.VIEWER:
                    continue
                payload["sender_id"] = str(conn.user_id)
                await room_manager.broadcast(board_id, payload, exclude=websocket)
    except WebSocketDisconnect:
        pass
    finally:
        room_manager.disconnect(board_id, conn)