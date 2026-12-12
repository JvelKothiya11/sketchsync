import uuid

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.board import BoardMember, BoardRole


async def _register_and_login(
    client: AsyncClient,
    email: str,
    display_name: str,
) -> tuple[uuid.UUID, dict[str, str]]:
    reg_res = await client.post(
        "/auth/register",
        json={
            "email": email,
            "password": "StrongPassword123",
            "display_name": display_name,
        },
    )
    assert reg_res.status_code == 201
    user_id = uuid.UUID(reg_res.json()["id"])

    login_res = await client.post(
        "/auth/login",
        json={"email": email, "password": "StrongPassword123"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]
    return user_id, {"Authorization": f"Bearer {token}"}


async def test_boards_require_authentication(client: AsyncClient) -> None:
    assert (await client.get("/boards")).status_code == 401
    assert (await client.post("/boards", json={"title": "Test"})).status_code == 401


async def test_owner_crud_and_archive_filtering(client: AsyncClient) -> None:
    _, owner_headers = await _register_and_login(client, "owner@example.com", "Owner")

    create_res = await client.post(
        "/boards",
        json={"title": "  Architecture Draft  "},
        headers=owner_headers,
    )
    assert create_res.status_code == 201
    board = create_res.json()
    board_id = board["id"]
    assert board["title"] == "Architecture Draft"
    assert board["role"] == "owner"
    assert board["is_archived"] is False

    # Listed by default
    list_res = await client.get("/boards", headers=owner_headers)
    assert list_res.status_code == 200
    assert [b["id"] for b in list_res.json()] == [board_id]

    # Archive hides it from default list, keeps it in include_archived=true
    archive_res = await client.patch(
        f"/boards/{board_id}",
        json={"is_archived": True},
        headers=owner_headers,
    )
    assert archive_res.status_code == 200
    assert archive_res.json()["is_archived"] is True

    active_list = await client.get("/boards", headers=owner_headers)
    assert active_list.json() == []

    all_list = await client.get("/boards?include_archived=true", headers=owner_headers)
    assert [b["id"] for b in all_list.json()] == [board_id]

    # Delete removes the board
    del_res = await client.delete(f"/boards/{board_id}", headers=owner_headers)
    assert del_res.status_code == 204
    assert (await client.get(f"/boards/{board_id}", headers=owner_headers)).status_code == 404


async def test_non_member_gets_404_on_all_single_board_routes(client: AsyncClient) -> None:
    _, owner_headers = await _register_and_login(client, "alice@example.com", "Alice")
    _, stranger_headers = await _register_and_login(client, "stranger@example.com", "Stranger")

    board_id = (
        await client.post("/boards", json={"title": "Private"}, headers=owner_headers)
    ).json()["id"]

    # Stranger cannot see it in list or probe it by ID (404 prevents ID enumeration)
    assert (await client.get("/boards", headers=stranger_headers)).json() == []
    assert (await client.get(f"/boards/{board_id}", headers=stranger_headers)).status_code == 404
    assert (
        await client.patch(
            f"/boards/{board_id}",
            json={"title": "Hacked"},
            headers=stranger_headers,
        )
    ).status_code == 404
    assert (
        await client.delete(f"/boards/{board_id}", headers=stranger_headers)
    ).status_code == 404


async def test_editor_and_viewer_role_permissions(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, owner_headers = await _register_and_login(client, "boss@example.com", "Boss")
    editor_id, editor_headers = await _register_and_login(client, "ed@example.com", "Editor")
    viewer_id, viewer_headers = await _register_and_login(client, "view@example.com", "Viewer")

    board_id = (
        await client.post("/boards", json={"title": "Team Board"}, headers=owner_headers)
    ).json()["id"]

    db_session.add_all(
        [
            BoardMember(board_id=uuid.UUID(board_id), user_id=editor_id, role=BoardRole.EDITOR),
            BoardMember(board_id=uuid.UUID(board_id), user_id=viewer_id, role=BoardRole.VIEWER),
        ]
    )
    await db_session.commit()

    # Editor can read and rename, but cannot archive or delete
    ed_get = await client.get(f"/boards/{board_id}", headers=editor_headers)
    assert ed_get.status_code == 200
    assert ed_get.json()["role"] == "editor"

    ed_rename = await client.patch(
        f"/boards/{board_id}",
        json={"title": "Renamed by Editor"},
        headers=editor_headers,
    )
    assert ed_rename.status_code == 200
    assert ed_rename.json()["title"] == "Renamed by Editor"

    ed_archive = await client.patch(
        f"/boards/{board_id}",
        json={"is_archived": True},
        headers=editor_headers,
    )
    assert ed_archive.status_code == 403
    assert (await client.delete(f"/boards/{board_id}", headers=editor_headers)).status_code == 403

    # Viewer can read, but cannot rename, archive, or delete
    view_get = await client.get(f"/boards/{board_id}", headers=viewer_headers)
    assert view_get.status_code == 200
    assert view_get.json()["role"] == "viewer"

    assert (
        await client.patch(
            f"/boards/{board_id}",
            json={"title": "Viewer Edit"},
            headers=viewer_headers,
        )
    ).status_code == 403
    assert (await client.delete(f"/boards/{board_id}", headers=viewer_headers)).status_code == 403