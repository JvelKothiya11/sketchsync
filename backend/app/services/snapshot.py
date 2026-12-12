import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.snapshot import BoardSnapshot


async def get_latest_snapshot(
    db: AsyncSession,
    board_id: uuid.UUID,
) -> BoardSnapshot | None:
    stmt = (
        select(BoardSnapshot)
        .where(BoardSnapshot.board_id == board_id)
        .order_by(BoardSnapshot.version.desc())
        .limit(1)
    )
    return await db.scalar(stmt)


async def save_snapshot(
    db: AsyncSession,
    board_id: uuid.UUID,
    yjs_state: bytes,
) -> BoardSnapshot:
    max_version = await db.scalar(
        select(func.coalesce(func.max(BoardSnapshot.version), 0)).where(
            BoardSnapshot.board_id == board_id
        )
    )
    snapshot = BoardSnapshot(
        board_id=board_id,
        yjs_state=yjs_state,
        version=(max_version or 0) + 1,
    )
    db.add(snapshot)
    await db.commit()
    await db.refresh(snapshot)
    return snapshot