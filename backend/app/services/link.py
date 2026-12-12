import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.board import Board, BoardMember, BoardRole
from app.models.link import BoardLink
from app.schemas.board import BoardRead
from app.schemas.link import BoardLinkCreate
from app.services.board import BoardPermissionError, get_board_with_role, to_board_read

ROLE_RANK: dict[BoardRole, int] = {
    BoardRole.VIEWER: 1,
    BoardRole.EDITOR: 2,
    BoardRole.OWNER: 3,
}


class LinkNotFoundError(Exception):
    pass


class LinkExpiredError(Exception):
    pass


async def create_board_link(
    db: AsyncSession,
    board_id: uuid.UUID,
    user_id: uuid.UUID,
    payload: BoardLinkCreate,
) -> BoardLink:
    _, role = await get_board_with_role(db, board_id, user_id)
    if role != BoardRole.OWNER:
        raise BoardPermissionError("Only the board owner can create share links")

    expires_at = (
        datetime.now(UTC) + timedelta(hours=payload.expires_in_hours)
        if payload.expires_in_hours is not None
        else None
    )
    link = BoardLink(
        board_id=board_id,
        token=secrets.token_urlsafe(32),
        role=payload.role,
        expires_at=expires_at,
    )
    db.add(link)
    await db.commit()
    await db.refresh(link)
    return link


async def list_board_links(
    db: AsyncSession,
    board_id: uuid.UUID,
    user_id: uuid.UUID,
) -> list[BoardLink]:
    _, role = await get_board_with_role(db, board_id, user_id)
    if role != BoardRole.OWNER:
        raise BoardPermissionError("Only the board owner can view share links")

    stmt = select(BoardLink).where(BoardLink.board_id == board_id)
    return list((await db.scalars(stmt)).all())


async def revoke_board_link(
    db: AsyncSession,
    board_id: uuid.UUID,
    link_id: uuid.UUID,
    user_id: uuid.UUID,
) -> None:
    _, role = await get_board_with_role(db, board_id, user_id)
    if role != BoardRole.OWNER:
        raise BoardPermissionError("Only the board owner can revoke share links")

    link = await db.scalar(
        select(BoardLink).where(BoardLink.id == link_id, BoardLink.board_id == board_id)
    )
    if link is None:
        raise LinkNotFoundError("Share link not found")

    await db.delete(link)
    await db.commit()


async def join_board_by_token(
    db: AsyncSession,
    token: str,
    user_id: uuid.UUID,
) -> BoardRead:
    link = await db.scalar(select(BoardLink).where(BoardLink.token == token))
    if link is None:
        raise LinkNotFoundError("Share link not found")

    if link.expires_at is not None and link.expires_at <= datetime.now(UTC):
        raise LinkExpiredError("Share link has expired")

    board = await db.get(Board, link.board_id)
    if board is None:
        raise LinkNotFoundError("Board not found")

    member = await db.scalar(
        select(BoardMember).where(
            BoardMember.board_id == board.id,
            BoardMember.user_id == user_id,
        )
    )
    if member is None:
        member = BoardMember(board_id=board.id, user_id=user_id, role=link.role)
        db.add(member)
        await db.commit()
        effective_role = link.role
    elif ROLE_RANK[link.role] > ROLE_RANK[member.role]:
        member.role = link.role
        await db.commit()
        effective_role = link.role
    else:
        effective_role = member.role

    return to_board_read(board, effective_role)