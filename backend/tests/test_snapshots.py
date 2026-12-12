import uuid

from httpx import AsyncClient
from pycrdt import Doc, Map
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.snapshot import get_latest_snapshot, save_snapshot


async def test_snapshot_save_load_and_pycrdt_merge(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await client.post(
        "/auth/register",
        json={
            "email": "snap@example.com",
            "password": "StrongPassword123",
            "display_name": "Snap",
        },
    )
    login_res = await client.post(
        "/auth/login",
        json={"email": "snap@example.com", "password": "StrongPassword123"},
    )
    token = login_res.json()["access_token"]

    board_res = await client.post(
        "/boards",
        json={"title": "Snapshot Board"},
        headers={"Authorization": f"Bearer {token}"},
    )
    board_id = uuid.UUID(board_res.json()["id"])

    assert await get_latest_snapshot(db_session, board_id) is None

    # Simulate two concurrent docs editing different elements, then merging
    doc_a = Doc()
    doc_a["elements"] = map_a = Map()
    map_a["shape-1"] = {"type": "rect", "x": 10}

    doc_b = Doc()
    doc_b["elements"] = map_b = Map()
    map_b["shape-2"] = {"type": "ellipse", "x": 50}

    merged = Doc()
    merged.apply_update(doc_a.get_update())
    merged.apply_update(doc_b.get_update())

    v1 = await save_snapshot(db_session, board_id, doc_a.get_update())
    v2 = await save_snapshot(db_session, board_id, merged.get_update())
    assert v1.version == 1
    assert v2.version == 2

    latest = await get_latest_snapshot(db_session, board_id)
    assert latest is not None
    assert latest.version == 2

    restored = Doc()
    restored["elements"] = restored_map = Map()
    restored.apply_update(latest.yjs_state)
    assert restored_map["shape-1"] == {"type": "rect", "x": 10}
    assert restored_map["shape-2"] == {"type": "ellipse", "x": 50}