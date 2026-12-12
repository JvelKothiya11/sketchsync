import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.models.user import User
from app.schemas.board import BoardRead
from app.schemas.link import BoardLinkCreate, BoardLinkRead
from app.services.board import BoardNotFoundError, BoardPermissionError
from app.services.link import (
    LinkExpiredError,
    LinkNotFoundError,
    create_board_link,
    join_board_by_token,
    list_board_links,
    revoke_board_link,
)

router = APIRouter(tags=["links"])


@router.post(
    "/boards/{board_id}/links",
    response_model=BoardLinkRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_link(
    board_id: uuid.UUID,
    payload: BoardLinkCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> BoardLinkRead:
    try:
        link = await create_board_link(db, board_id, current_user.id, payload)
    except BoardNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except BoardPermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    return BoardLinkRead.model_validate(link)


@router.get("/boards/{board_id}/links", response_model=list[BoardLinkRead])
async def list_links(
    board_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[BoardLinkRead]:
    try:
        links = await list_board_links(db, board_id, current_user.id)
    except BoardNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except BoardPermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    return [BoardLinkRead.model_validate(link) for link in links]


@router.delete(
    "/boards/{board_id}/links/{link_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_link(
    board_id: uuid.UUID,
    link_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    try:
        await revoke_board_link(db, board_id, link_id, current_user.id)
    except (BoardNotFoundError, LinkNotFoundError) as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except BoardPermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/join/{token}", response_model=BoardRead)
async def join_board(
    token: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> BoardRead:
    try:
        return await join_board_by_token(db, token, current_user.id)
    except LinkNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except LinkExpiredError as exc:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail=str(exc)) from exc