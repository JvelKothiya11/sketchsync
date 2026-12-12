import uuid
from collections import defaultdict
from dataclasses import dataclass
from typing import Any

from fastapi import WebSocket

from app.models.board import BoardRole


@dataclass(eq=False)
class RoomConnection:
    websocket: WebSocket
    user_id: uuid.UUID
    display_name: str
    role: BoardRole


class RoomManager:
    def __init__(self) -> None:
        self._rooms: dict[uuid.UUID, list[RoomConnection]] = defaultdict(list)

    def connect(self, board_id: uuid.UUID, conn: RoomConnection) -> None:
        self._rooms[board_id].append(conn)

    def disconnect(self, board_id: uuid.UUID, conn: RoomConnection) -> None:
        clients = self._rooms.get(board_id)
        if not clients:
            return
        if conn in clients:
            clients.remove(conn)
        if not clients:
            del self._rooms[board_id]

    async def broadcast(
        self,
        board_id: uuid.UUID,
        message: dict[str, Any],
        exclude: WebSocket | None = None,
    ) -> None:
        clients = list(self._rooms.get(board_id, ()))
        for client in clients:
            if client.websocket is exclude:
                continue
            try:
                await client.websocket.send_json(message)
            except Exception:
                self.disconnect(board_id, client)


room_manager = RoomManager()