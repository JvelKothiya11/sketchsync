import asyncio

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import DUMMY_PASSWORD_HASH, hash_password, verify_password
from app.models.user import User
from app.schemas.auth import LoginRequest, RegisterRequest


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