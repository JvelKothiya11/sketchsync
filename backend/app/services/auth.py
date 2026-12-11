import asyncio
import uuid
from datetime import timedelta

import jwt
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import (
    DUMMY_PASSWORD_HASH,
    create_access_token,
    create_refresh_token,
    decode_refresh_token,
    hash_password,
    verify_password,
)
from app.models.user import User
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse


class EmailAlreadyExistsError(Exception):
    pass


async def register_user(db: AsyncSession, payload: RegisterRequest) -> User:
    existing = await db.scalar(select(User).where(User.email == payload.email))
    if existing is not None:
        raise EmailAlreadyExistsError("An account with this email already exists")

    password_hash = await asyncio.to_thread(hash_password, payload.password)
    user = User(
        email=payload.email,
        password_hash=password_hash,
        display_name=payload.display_name,
    )
    db.add(user)

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise EmailAlreadyExistsError("An account with this email already exists") from exc

    await db.refresh(user)
    return user

class InvalidCredentialsError(Exception):
    pass


async def authenticate_user(db: AsyncSession, payload: LoginRequest) -> User:
    user = await db.scalar(select(User).where(User.email == payload.email))
    if user is None or user.password_hash is None:
        await asyncio.to_thread(verify_password, payload.password, DUMMY_PASSWORD_HASH)
        raise InvalidCredentialsError("Invalid email or password")

    is_valid = await asyncio.to_thread(verify_password, payload.password, user.password_hash)
    if not is_valid:
        raise InvalidCredentialsError("Invalid email or password")

    return user

def _refresh_key(jti: uuid.UUID | str) -> str:
    return f"refresh_token:{jti}"

async def issue_token_pair(redis: Redis, user_id: uuid.UUID) -> TokenResponse:
    access_token = create_access_token(user_id)
    refresh_token, jti = create_refresh_token(user_id)
    ttl = int(timedelta(days=settings.refresh_token_expire_days).total_seconds())
    await redis.set(_refresh_key(jti), str(user_id), ex=ttl)
    return TokenResponse(access_token=access_token, refresh_token=refresh_token)

async def refresh_token_pair(
        db: AsyncSession,
        redis: Redis,
        refresh_token: str,
) -> TokenResponse:
    try:
        user_id, jti = decode_refresh_token(refresh_token)
    except (jwt.PyJWTError, ValueError) as exc:
        raise InvalidCredentialsError("Invalid refresh token") from exc

    stored_user_id = await redis.getdel(_refresh_key(jti))
    if stored_user_id is None or stored_user_id != str(user_id):
        raise InvalidCredentialsError("Refresh token revoked or expired")

    user = await db.get(User, user_id)
    if user is None:
        raise InvalidCredentialsError("User no longer exists")

    return await issue_token_pair(redis, user_id)

async def revoke_refresh_token(redis: Redis, refresh_token: str) -> None:
    try:
        _, jti = decode_refresh_token(refresh_token)
    except (jwt.PyJWTError, ValueError):
        return
    await redis.delete(_refresh_key(jti))