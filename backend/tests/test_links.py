import uuid
from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.link import BoardLink


async def _register_and_login(
    client: AsyncClient,
    email: str,
    display_name: str,
) -> dict[str, str]:
    await client.post(
        "/auth/register",
        json={"email": email, "password": "StrongPassword123", "display_name": display_name},
    )
    login = await client.post(
        "/auth/login",
        json={"email": email, "password": "StrongPassword123"},
    )
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


async def test_share_link_join_upgrade_and_owner_protection(client: AsyncClient) -> None:
    owner_headers = await _register_and_login(client, "link-own@example.com", "Owner")
    guest_headers = await _register_and_login(client, "link-guest@example.com", "Guest")

    board_id = (
        await client.post("/boards", json={"title": "Shared Board"}, headers=owner_headers)
    ).json()["id"]

    # Disallow owner-role share links
    bad_link = await client.post(
        f"/boards/{board_id}/links",
        json={"role": "owner"},
        headers=owner_headers,
    )
    assert bad_link.status_code == 422

    # Create viewer link & join as guest
    viewer_link = await client.post(
        f"/boards/{board_id}/links",
        json={"role": "viewer"},
        headers=owner_headers,
    )
    assert viewer_link.status_code == 201
    viewer_token = viewer_link.json()["token"]
    assert len(viewer_token) >= 32

    joined = await client.post(f"/join/{viewer_token}", headers=guest_headers)
    assert joined.status_code == 200
    assert joined.json()["role"] == "viewer"

    # Viewer cannot create links (403)
    forbidden = await client.post(
        f"/boards/{board_id}/links",
        json={"role": "editor"},
        headers=guest_headers,
    )
    assert forbidden.status_code == 403

    # Owner clicking their own viewer link stays owner
    owner_join = await client.post(f"/join/{viewer_token}", headers=owner_headers)
    assert owner_join.status_code == 200
    assert owner_join.json()["role"] == "owner"

    # Editor link upgrades guest from viewer -> editor
    editor_link = await client.post(
        f"/boards/{board_id}/links",
        json={"role": "editor", "expires_in_hours": 24},
        headers=owner_headers,
    )
    assert editor_link.status_code == 201
    upgraded = await client.post(
        f"/join/{editor_link.json()['token']}",
        headers=guest_headers,
    )
    assert upgraded.status_code == 200
    assert upgraded.json()["role"] == "editor"


async def test_expired_and_revoked_links(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    owner_headers = await _register_and_login(client, "exp-own@example.com", "Owner")
    guest_headers = await _register_and_login(client, "exp-guest@example.com", "Guest")

    board_id = (
        await client.post("/boards", json={"title": "Expiring"}, headers=owner_headers)
    ).json()["id"]

    link_res = await client.post(
        f"/boards/{board_id}/links",
        json={"role": "viewer", "expires_in_hours": 1},
        headers=owner_headers,
    )
    link_id = uuid.UUID(link_res.json()["id"])
    token = link_res.json()["token"]

    # Force expiry in DB
    await db_session.execute(
        update(BoardLink)
        .where(BoardLink.id == link_id)
        .values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
    )
    await db_session.commit()

    expired_res = await client.post(f"/join/{token}", headers=guest_headers)
    assert expired_res.status_code == 410

    # Revoke removes the link
    del_res = await client.delete(f"/boards/{board_id}/links/{link_id}", headers=owner_headers)
    assert del_res.status_code == 204
    assert (await client.post(f"/join/{token}", headers=guest_headers)).status_code == 404