import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.board import Board, BoardMember, BoardRole
from app.schemas.board import BoardCreate, BoardRead, BoardUpdate


class BoardNotFoundError(Exception):
    pass


class BoardPermissionError(Exception):
    pass


def _to_board_read(board: Board, role: BoardRole) -> BoardRead:
    return BoardRead(
        id=board.id,
        owner_id=board.owner_id,
        title=board.title,
        is_archived=board.is_archived,
        role=role,
        created_at=board.created_at,
        updated_at=board.updated_at,
    )


async def _get_board_with_role(
    db: AsyncSession,
    board_id: uuid.UUID,
    user_id: uuid.UUID,
) -> tuple[Board, BoardRole]:
    stmt = (
        select(Board, BoardMember.role)
        .join(BoardMember, BoardMember.board_id == Board.id)
        .where(Board.id == board_id, BoardMember.user_id == user_id)
    )
    row = (await db.execute(stmt)).first()
    if row is None:
        raise BoardNotFoundError("Board not found")
    return row[0], row[1]


async def create_board(
    db: AsyncSession,
    owner_id: uuid.UUID,
    payload: BoardCreate,
) -> BoardRead:
    board = Board(owner_id=owner_id, title=payload.title)
    db.add(board)
    await db.flush()

    membership = BoardMember(
        board_id=board.id,
        user_id=owner_id,
        role=BoardRole.OWNER,
    )
    db.add(membership)
    await db.commit()
    await db.refresh(board)
    return _to_board_read(board, BoardRole.OWNER)


async def list_user_boards(
    db: AsyncSession,
    user_id: uuid.UUID,
    include_archived: bool = False,
) -> list[BoardRead]:
    stmt = (
        select(Board, BoardMember.role)
        .join(BoardMember, BoardMember.board_id == Board.id)
        .where(BoardMember.user_id == user_id)
        .order_by(Board.updated_at.desc())
    )
    if not include_archived:
        stmt = stmt.where(Board.is_archived.is_(False))

    rows = (await db.execute(stmt)).all()
    return [_to_board_read(board, role) for board, role in rows]


async def get_board(
    db: AsyncSession,
    board_id: uuid.UUID,
    user_id: uuid.UUID,
) -> BoardRead:
    board, role = await _get_board_with_role(db, board_id, user_id)
    return _to_board_read(board, role)


async def update_board(
    db: AsyncSession,
    board_id: uuid.UUID,
    user_id: uuid.UUID,
    payload: BoardUpdate,
) -> BoardRead:
    board, role = await _get_board_with_role(db, board_id, user_id)

    if role == BoardRole.VIEWER:
        raise BoardPermissionError("Viewers cannot modify this board")

    if payload.is_archived is not None and role != BoardRole.OWNER:
        raise BoardPermissionError("Only the board owner can archive or unarchive a board")

    if payload.title is not None:
        board.title = payload.title
    if payload.is_archived is not None:
        board.is_archived = payload.is_archived

    await db.commit()
    await db.refresh(board)
    return _to_board_read(board, role)


async def delete_board(
    db: AsyncSession,
    board_id: uuid.UUID,
    user_id: uuid.UUID,
) -> None:
    board, role = await _get_board_with_role(db, board_id, user_id)
    if role != BoardRole.OWNER:
        raise BoardPermissionError("Only the board owner can delete a board")

    await db.delete(board)
    await db.commit()