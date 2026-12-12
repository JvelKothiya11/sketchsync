import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.board import BoardRole


class BoardLinkCreate(BaseModel):
    role: BoardRole = BoardRole.VIEWER
    expires_in_hours: int | None = Field(default=None, ge=1, le=720)

    @field_validator("role")
    @classmethod
    def disallow_owner_role(cls, value: BoardRole) -> BoardRole:
        if value == BoardRole.OWNER:
            raise ValueError("Share links can only grant editor or viewer access")
        return value


class BoardLinkRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    board_id: uuid.UUID
    token: str
    role: BoardRole
    expires_at: datetime | None