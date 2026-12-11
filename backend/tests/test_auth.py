from httpx import AsyncClient


async def test_register_normalizes_email_and_hides_password(client: AsyncClient) -> None:
    response = await client.post(
        "/auth/register",
        json={
            "email": "  Alice@Example.COM ",
            "password": "StrongPassword123",
            "display_name": "  Alice  ",
        },
    )
    assert response.status_code == 201
    data = response.json()
    assert data["email"] == "alice@example.com"
    assert data["display_name"] == "Alice"
    assert "password_hash" not in data
    assert "password" not in data


async def test_register_duplicate_email_returns_409(client: AsyncClient) -> None:
    payload = {
        "email": "bob@example.com",
        "password": "StrongPassword123",
        "display_name": "Bob",
    }
    first = await client.post("/auth/register", json=payload)
    assert first.status_code == 201

    duplicate = await client.post(
        "/auth/register",
        json={**payload, "email": "BOB@example.com"},
    )
    assert duplicate.status_code == 409


async def test_login_and_me_flow(client: AsyncClient) -> None:
    await client.post(
        "/auth/register",
        json={
            "email": "carol@example.com",
            "password": "StrongPassword123",
            "display_name": "Carol",
        },
    )

    login_res = await client.post(
        "/auth/login",
        json={"email": "CAROL@example.com", "password": "StrongPassword123"},
    )
    assert login_res.status_code == 200
    tokens = login_res.json()
    assert tokens["token_type"] == "bearer"
    assert tokens["access_token"]
    assert tokens["refresh_token"]

    me_res = await client.get(
        "/auth/me",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "carol@example.com"


async def test_login_wrong_password_and_unauthenticated_me(client: AsyncClient) -> None:
    await client.post(
        "/auth/register",
        json={
            "email": "dave@example.com",
            "password": "StrongPassword123",
            "display_name": "Dave",
        },
    )

    bad_login = await client.post(
        "/auth/login",
        json={"email": "dave@example.com", "password": "WrongPassword"},
    )
    assert bad_login.status_code == 401

    unauth_me = await client.get("/auth/me")
    assert unauth_me.status_code == 401


async def test_refresh_rotates_token_and_rejects_replay(client: AsyncClient) -> None:
    await client.post(
        "/auth/register",
        json={
            "email": "eve@example.com",
            "password": "StrongPassword123",
            "display_name": "Eve",
        },
    )
    login_res = await client.post(
        "/auth/login",
        json={"email": "eve@example.com", "password": "StrongPassword123"},
    )
    tokens = login_res.json()

    # Valid refresh succeeds and issues a new pair
    refresh_res = await client.post(
        "/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert refresh_res.status_code == 200
    new_tokens = refresh_res.json()
    assert new_tokens["refresh_token"] != tokens["refresh_token"]

    # Replaying the old refresh token is rejected
    replay_res = await client.post(
        "/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert replay_res.status_code == 401

    # Passing an access token to /auth/refresh is rejected
    wrong_type_res = await client.post(
        "/auth/refresh",
        json={"refresh_token": tokens["access_token"]},
    )
    assert wrong_type_res.status_code == 401


async def test_logout_revokes_refresh_token(client: AsyncClient) -> None:
    await client.post(
        "/auth/register",
        json={
            "email": "frank@example.com",
            "password": "StrongPassword123",
            "display_name": "Frank",
        },
    )
    login_res = await client.post(
        "/auth/login",
        json={"email": "frank@example.com", "password": "StrongPassword123"},
    )
    refresh_token = login_res.json()["refresh_token"]

    logout_res = await client.post(
        "/auth/logout",
        json={"refresh_token": refresh_token},
    )
    assert logout_res.status_code == 204

    after_logout = await client.post(
        "/auth/refresh",
        json={"refresh_token": refresh_token},
    )
    assert after_logout.status_code == 401