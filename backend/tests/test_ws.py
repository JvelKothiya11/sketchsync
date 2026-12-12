import uuid
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from starlette.websockets import WebSocketDisconnect

from app.core.database import get_session_maker
from app.main import app
from app.models.board import BoardMember, BoardRole
from tests.conftest import TEST_DATABASE_URL


def _override_session_maker() -> async_sessionmaker[AsyncSession]:
    engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    return async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)


@pytest.fixture
def ws_client() -> Generator[TestClient, None, None]:
    app.dependency_overrides[get_session_maker] = _override_session_maker
    try:
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()


async def _create_user_and_token(
    client: AsyncClient,
    email: str,
    display_name: str,
) -> tuple[uuid.UUID, str]:
    reg = await client.post(
        "/auth/register",
        json={"email": email, "password": "StrongPassword123", "display_name": display_name},
    )
    assert reg.status_code == 201
    login = await client.post(
        "/auth/login",
        json={"email": email, "password": "StrongPassword123"},
    )
    assert login.status_code == 200
    return uuid.UUID(reg.json()["id"]), login.json()["access_token"]


def test_ws_rejects_invalid_token_with_4401(ws_client: TestClient) -> None:
    board_id = uuid.uuid4()
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with ws_client.websocket_connect(f"/ws/boards/{board_id}?token=not-a-jwt") as ws:
            ws.receive_text()
    assert exc_info.value.code == 4401


def test_ws_rejects_disallowed_origin_with_4403(ws_client: TestClient) -> None:
    board_id = uuid.uuid4()
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with ws_client.websocket_connect(
            f"/ws/boards/{board_id}?token=anything",
            headers={"Origin": "https://evil.example"},
        ) as ws:
            ws.receive_text()
    assert exc_info.value.code == 4403


async def test_ws_rejects_non_member_with_4403(
    client: AsyncClient,
    ws_client: TestClient,
) -> None:
    _, owner_token = await _create_user_and_token(client, "ws-owner@example.com", "Owner")
    _, stranger_token = await _create_user_and_token(
        client, "ws-stranger@example.com", "Stranger"
    )

    board_res = await client.post(
        "/boards",
        json={"title": "WS Board"},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    board_id = board_res.json()["id"]

    with pytest.raises(WebSocketDisconnect) as exc_info:
        with ws_client.websocket_connect(f"/ws/boards/{board_id}?token={stranger_token}") as ws:
            ws.receive_text()
    assert exc_info.value.code == 4403


async def test_ws_broadcasts_owner_edits_and_drops_viewer_edits(
    client: AsyncClient,
    db_session: AsyncSession,
    ws_client: TestClient,
) -> None:
    owner_id, owner_token = await _create_user_and_token(client, "room-own@example.com", "Owner")
    viewer_id, viewer_token = await _create_user_and_token(
        client, "room-view@example.com", "Viewer"
    )

    board_res = await client.post(
        "/boards",
        json={"title": "Live Room"},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    board_id = board_res.json()["id"]

    db_session.add(
        BoardMember(board_id=uuid.UUID(board_id), user_id=viewer_id, role=BoardRole.VIEWER)
    )
    await db_session.commit()

    with (
        ws_client.websocket_connect(f"/ws/boards/{board_id}?token={owner_token}") as owner_ws,
        ws_client.websocket_connect(f"/ws/boards/{board_id}?token={viewer_token}") as viewer_ws,
    ):
        # Owner edit reaches viewer with server-stamped sender_id
        owner_ws.send_json(
            {"type": "element:upsert", "element": {"id": "el-1", "type": "pen"}}
        )
        received = viewer_ws.receive_json()
        assert received["type"] == "element:upsert"
        assert received["element"]["id"] == "el-1"
        assert received["sender_id"] == str(owner_id)

        # Viewer edit is silently dropped; ping still works so we can verify no edit arrived
        viewer_ws.send_json(
            {"type": "element:upsert", "element": {"id": "evil", "type": "pen"}}
        )
        owner_ws.send_json({"type": "ping"})
        assert owner_ws.receive_json() == {"type": "pong"}