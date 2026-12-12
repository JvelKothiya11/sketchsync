import asyncio
import contextlib
import uuid
from dataclasses import dataclass, field

from fastapi import WebSocket
from pycrdt import Doc
from redis.asyncio import Redis, from_url
from redis.asyncio.client import PubSub
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.models.board import BoardRole
from app.services.snapshot import get_latest_snapshot, save_snapshot

MSG_SYNC = 0
MSG_UPDATE = 1
MSG_AWARENESS = 2
INSTANCE_ID_LEN = 16


@dataclass(eq=False)
class RoomConnection:
    websocket: WebSocket
    user_id: uuid.UUID
    display_name: str
    role: BoardRole


@dataclass
class RoomState:
    doc: Doc = field(default_factory=Doc)
    clients: list[RoomConnection] = field(default_factory=list)
    dirty: bool = False
    save_task: asyncio.Task[None] | None = None
    save_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    pubsub: PubSub | None = None
    pubsub_task: asyncio.Task[None] | None = None


class RoomManager:
    def __init__(self, debounce_seconds: float = 2.0, redis_url: str | None = None) -> None:
        self._rooms: dict[uuid.UUID, RoomState] = {}
        self._locks: dict[uuid.UUID, asyncio.Lock] = {}
        self._debounce_seconds = debounce_seconds
        self._redis_url = redis_url or settings.redis_url
        self._instance_id = uuid.uuid4().bytes
        self._pub_client: Redis | None = None

    def set_redis_url(self, redis_url: str) -> None:
        self._redis_url = redis_url

    def _get_pub_client(self) -> Redis:
        if self._pub_client is None:
            self._pub_client = from_url(self._redis_url, decode_responses=False)
        return self._pub_client

    @staticmethod
    def _channel(board_id: uuid.UUID) -> str:
        return f"board:{board_id}"

    def _get_lock(self, board_id: uuid.UUID) -> asyncio.Lock:
        lock = self._locks.get(board_id)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[board_id] = lock
        return lock

    async def connect(
        self,
        board_id: uuid.UUID,
        conn: RoomConnection,
        session_maker: async_sessionmaker[AsyncSession],
    ) -> bytes:
        async with self._get_lock(board_id):
            room = self._rooms.get(board_id)
            if room is None:
                doc = Doc()
                async with session_maker() as db:
                    latest = await get_latest_snapshot(db, board_id)
                    if latest is not None:
                        doc.apply_update(latest.yjs_state)
                room = RoomState(doc=doc)
                self._rooms[board_id] = room
                await self._start_pubsub(board_id, room)

            room.clients.append(conn)
            return bytes([MSG_SYNC]) + room.doc.get_update()

    async def _start_pubsub(self, board_id: uuid.UUID, room: RoomState) -> None:
        pubsub = self._get_pub_client().pubsub()
        await pubsub.subscribe(self._channel(board_id))
        room.pubsub = pubsub
        room.pubsub_task = asyncio.create_task(self._listen_pubsub(board_id, room, pubsub))

    async def _listen_pubsub(
        self,
        board_id: uuid.UUID,
        room: RoomState,
        pubsub: PubSub,
    ) -> None:
        try:
            async for message in pubsub.listen():
                if message.get("type") != "message":
                    continue
                data = message.get("data")
                if not isinstance(data, bytes) or len(data) <= INSTANCE_ID_LEN:
                    continue
                sender_id, frame = data[:INSTANCE_ID_LEN], data[INSTANCE_ID_LEN:]
                if sender_id == self._instance_id:
                    continue

                if frame[0] == MSG_UPDATE:
                    with contextlib.suppress(Exception):
                        room.doc.apply_update(frame[1:])
                await self.broadcast_local(board_id, frame)
        except asyncio.CancelledError:
            raise
        except Exception:
            pass

    async def disconnect(
        self,
        board_id: uuid.UUID,
        conn: RoomConnection,
        session_maker: async_sessionmaker[AsyncSession],
    ) -> None:
        async with self._get_lock(board_id):
            room = self._rooms.get(board_id)
            if room is None:
                return
            if conn in room.clients:
                room.clients.remove(conn)

            if not room.clients:
                if room.pubsub_task is not None and not room.pubsub_task.done():
                    room.pubsub_task.cancel()
                    with contextlib.suppress(asyncio.CancelledError):
                        await room.pubsub_task
                if room.pubsub is not None:
                    with contextlib.suppress(Exception):
                        await room.pubsub.unsubscribe(self._channel(board_id))
                        await room.pubsub.aclose()
                if room.save_task is not None and not room.save_task.done():
                    room.save_task.cancel()
                    with contextlib.suppress(asyncio.CancelledError):
                        await room.save_task
                await self._flush_snapshot(board_id, room, session_maker)
                del self._rooms[board_id]
                self._locks.pop(board_id, None)

    def apply_update(
        self,
        board_id: uuid.UUID,
        update: bytes,
        session_maker: async_sessionmaker[AsyncSession],
    ) -> bool:
        room = self._rooms.get(board_id)
        if room is None:
            return False
        try:
            room.doc.apply_update(update)
        except Exception:
            return False

        room.dirty = True
        self._schedule_snapshot(board_id, room, session_maker)
        return True

    def _schedule_snapshot(
        self,
        board_id: uuid.UUID,
        room: RoomState,
        session_maker: async_sessionmaker[AsyncSession],
    ) -> None:
        if room.save_task is not None and not room.save_task.done():
            room.save_task.cancel()

        async def _debounced() -> None:
            await asyncio.sleep(self._debounce_seconds)
            await self._flush_snapshot(board_id, room, session_maker)

        room.save_task = asyncio.create_task(_debounced())

    async def _flush_snapshot(
        self,
        board_id: uuid.UUID,
        room: RoomState,
        session_maker: async_sessionmaker[AsyncSession],
    ) -> None:
        async with room.save_lock:
            if not room.dirty:
                return
            room.dirty = False
            state = room.doc.get_update()
            async with session_maker() as db:
                await save_snapshot(db, board_id, state)

    async def broadcast_local(
        self,
        board_id: uuid.UUID,
        frame: bytes,
        exclude: WebSocket | None = None,
    ) -> None:
        room = self._rooms.get(board_id)
        if room is None:
            return
        for client in list(room.clients):
            if client.websocket is exclude:
                continue
            with contextlib.suppress(Exception):
                await client.websocket.send_bytes(frame)

    async def broadcast_and_publish(
        self,
        board_id: uuid.UUID,
        frame: bytes,
        exclude: WebSocket | None = None,
    ) -> None:
        await self.broadcast_local(board_id, frame, exclude=exclude)
        with contextlib.suppress(Exception):
            await self._get_pub_client().publish(
                self._channel(board_id),
                self._instance_id + frame,
            )

    async def aclose(self) -> None:
        if self._pub_client is not None:
            await self._pub_client.aclose()
            self._pub_client = None


room_manager = RoomManager()