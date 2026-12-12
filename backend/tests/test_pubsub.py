import asyncio
import uuid

from pycrdt import Doc, Map

from app.models.board import BoardRole
from app.ws.room_manager import MSG_UPDATE, RoomConnection, RoomManager
from tests.conftest import TEST_REDIS_URL, TestSessionLocal


class _FakeWebSocket:
    def __init__(self) -> None:
        self.received: list[bytes] = []

    async def send_bytes(self, data: bytes) -> None:
        self.received.append(data)


async def test_two_room_managers_sync_via_redis_pubsub() -> None:
    board_id = uuid.uuid4()
    manager_a = RoomManager(redis_url=TEST_REDIS_URL)
    manager_b = RoomManager(redis_url=TEST_REDIS_URL)

    ws_a = _FakeWebSocket()
    ws_b = _FakeWebSocket()
    conn_a = RoomConnection(
        websocket=ws_a,  # type: ignore[arg-type]
        user_id=uuid.uuid4(),
        display_name="User A",
        role=BoardRole.OWNER,
    )
    conn_b = RoomConnection(
        websocket=ws_b,  # type: ignore[arg-type]
        user_id=uuid.uuid4(),
        display_name="User B",
        role=BoardRole.EDITOR,
    )

    try:
        await manager_a.connect(board_id, conn_a, TestSessionLocal)
        await manager_b.connect(board_id, conn_b, TestSessionLocal)

        doc_a = Doc()
        doc_a["elements"] = map_a = Map()
        map_a["shape-1"] = {"type": "rect", "x": 42}
        frame = bytes([MSG_UPDATE]) + doc_a.get_update()

        assert manager_a.apply_update(board_id, frame[1:], TestSessionLocal)
        await manager_a.broadcast_and_publish(board_id, frame, exclude=ws_a)  # type: ignore[arg-type]

        # Wait briefly for Redis Pub/Sub delivery to manager_b
        for _ in range(20):
            if ws_b.received:
                break
            await asyncio.sleep(0.05)

        assert ws_b.received == [frame]
        assert ws_a.received == []  # No echo back to publisher instance

        doc_b = Doc()
        doc_b["elements"] = map_b = Map()
        doc_b.apply_update(manager_b._rooms[board_id].doc.get_update())
        assert map_b["shape-1"] == {"type": "rect", "x": 42}
    finally:
        # Clear dirty so fake board_id doesn't try to insert without a boards row
        for mgr in (manager_a, manager_b):
            room = mgr._rooms.get(board_id)
            if room is not None:
                room.dirty = False
        await manager_a.disconnect(board_id, conn_a, TestSessionLocal)
        await manager_b.disconnect(board_id, conn_b, TestSessionLocal)
        await manager_a.aclose()
        await manager_b.aclose()