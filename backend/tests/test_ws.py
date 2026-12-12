import uuid
from collections.abc import AsyncGenerator, Generator

import pytest
from fastapi.testclient import TestClient
from pycrdt import Doc, Map
from redis.asyncio import Redis, from_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from starlette.websockets import WebSocketDisconnect

from app.core.database import get_db, get_session_maker
from app.core.redis import get_redis
from app.main import app
from app.models.board import BoardMember, BoardRole
from app.ws.room_manager import MSG_AWARENESS, MSG_SYNC, MSG_UPDATE, room_manager
from tests.conftest import TEST_DATABASE_URL, TEST_REDIS_URL


class WsHarness:
    def __init__(
        self,
        client: TestClient,
        session_local: async_sessionmaker[AsyncSession],
    ) -> None:
        self.client = client
        self.session_local = session_local

    def add_member(self, board_id: str, user_id: uuid.UUID, role: BoardRole) -> None:
        async def _insert() -> None:
            async with self.session_local() as db:
                db.add(BoardMember(board_id=uuid.UUID(board_id), user_id=user_id, role=role))
                await db.commit()

        assert self.client.portal is not None
        self.client.portal.call(_insert)


@pytest.fixture
def ws_harness() -> Generator[WsHarness, None, None]:
    ws_engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    ws_session_local = async_sessionmaker(
        bind=ws_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    room_manager.set_redis_url(TEST_REDIS_URL)

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with ws_session_local() as session:
            yield session

    def override_session_maker() -> async_sessionmaker[AsyncSession]:
        return ws_session_local

    async def override_get_redis() -> AsyncGenerator[Redis, None]:
        redis = from_url(TEST_REDIS_URL, encoding="utf-8", decode_responses=True)
        try:
            yield redis
        finally:
            await redis.aclose()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_session_maker] = override_session_maker
    app.dependency_overrides[get_redis] = override_get_redis

    try:
        with TestClient(app) as client:
            try:
                yield WsHarness(client, ws_session_local)
            finally:
                if client.portal is not None:
                    client.portal.call(ws_engine.dispose)
    finally:
        app.dependency_overrides.clear()


def _create_user_and_token(
    client: TestClient,
    email: str,
    display_name: str,
) -> tuple[uuid.UUID, str]:
    reg = client.post(
        "/auth/register",
        json={"email": email, "password": "StrongPassword123", "display_name": display_name},
    )
    assert reg.status_code == 201
    login = client.post(
        "/auth/login",
        json={"email": email, "password": "StrongPassword123"},
    )
    assert login.status_code == 200
    return uuid.UUID(reg.json()["id"]), login.json()["access_token"]


def test_ws_rejects_invalid_token_with_4401(ws_harness: WsHarness) -> None:
    board_id = uuid.uuid4()
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with ws_harness.client.websocket_connect(f"/ws/boards/{board_id}?token=not-a-jwt") as ws:
            ws.receive_text()
    assert exc_info.value.code == 4401


def test_ws_rejects_disallowed_origin_with_4403(ws_harness: WsHarness) -> None:
    board_id = uuid.uuid4()
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with ws_harness.client.websocket_connect(
            f"/ws/boards/{board_id}?token=anything",
            headers={"Origin": "https://evil.example"},
        ) as ws:
            ws.receive_text()
    assert exc_info.value.code == 4403


def test_ws_rejects_non_member_with_4403(ws_harness: WsHarness) -> None:
    _, owner_token = _create_user_and_token(ws_harness.client, "ws-owner@example.com", "Owner")
    _, stranger_token = _create_user_and_token(
        ws_harness.client, "ws-stranger@example.com", "Stranger"
    )

    board_res = ws_harness.client.post(
        "/boards",
        json={"title": "WS Board"},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    board_id = board_res.json()["id"]

    with pytest.raises(WebSocketDisconnect) as exc_info:
        with ws_harness.client.websocket_connect(
            f"/ws/boards/{board_id}?token={stranger_token}"
        ) as ws:
            ws.receive_text()
    assert exc_info.value.code == 4403


def test_ws_yjs_sync_drops_viewer_updates_and_persists_snapshot(ws_harness: WsHarness) -> None:
    _, owner_token = _create_user_and_token(
        ws_harness.client, "room-own@example.com", "Owner"
    )
    viewer_id, viewer_token = _create_user_and_token(
        ws_harness.client, "room-view@example.com", "Viewer"
    )

    board_res = ws_harness.client.post(
        "/boards",
        json={"title": "Yjs Room"},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    board_id = board_res.json()["id"]
    ws_harness.add_member(board_id, viewer_id, BoardRole.VIEWER)

    owner_doc = Doc()
    owner_doc["elements"] = owner_map = Map()
    viewer_doc = Doc()
    viewer_doc["elements"] = viewer_map = Map()

    with (
        ws_harness.client.websocket_connect(
            f"/ws/boards/{board_id}?token={owner_token}"
        ) as owner_ws,
        ws_harness.client.websocket_connect(
            f"/ws/boards/{board_id}?token={viewer_token}"
        ) as viewer_ws,
    ):
        # Both receive initial MSG_SYNC frame
        sync_owner = owner_ws.receive_bytes()
        sync_viewer = viewer_ws.receive_bytes()
        assert sync_owner[0] == MSG_SYNC
        assert sync_viewer[0] == MSG_SYNC

        # Owner draws a shape and sends MSG_UPDATE
        owner_map["el-1"] = {"type": "pen", "x": 12}
        owner_ws.send_bytes(bytes([MSG_UPDATE]) + owner_doc.get_update())

        relayed = viewer_ws.receive_bytes()
        assert relayed[0] == MSG_UPDATE
        viewer_doc.apply_update(relayed[1:])
        assert viewer_map["el-1"] == {"type": "pen", "x": 12}

        # Awareness relays cleanly without mutating the document
        viewer_ws.send_bytes(bytes([MSG_AWARENESS]) + b"cursor-data")
        awareness_msg = owner_ws.receive_bytes()
        assert awareness_msg == bytes([MSG_AWARENESS]) + b"cursor-data"

        # Viewer update is dropped (not relayed to owner)
        viewer_map["evil"] = {"type": "pen", "x": 99}
        viewer_ws.send_bytes(bytes([MSG_UPDATE]) + viewer_doc.get_update())
        owner_ws.send_json({"type": "ping"})
        assert owner_ws.receive_json() == {"type": "pong"}

    # All clients disconnected -> snapshot flushed to PostgreSQL!
    # Reconnecting loads persisted Yjs state into a fresh room & doc
    rejoin_doc = Doc()
    rejoin_doc["elements"] = rejoin_map = Map()
    with ws_harness.client.websocket_connect(
        f"/ws/boards/{board_id}?token={owner_token}"
    ) as rejoin_ws:
        rejoin_sync = rejoin_ws.receive_bytes()
        assert rejoin_sync[0] == MSG_SYNC
        rejoin_doc.apply_update(rejoin_sync[1:])
        assert rejoin_map["el-1"] == {"type": "pen", "x": 12}
        assert "evil" not in rejoin_map