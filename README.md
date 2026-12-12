# SketchSync

[![CI](https://github.com/JvelKothiya11/sketchsync/actions/workflows/ci.yml/badge.svg)](https://github.com/JvelKothiya11/sketchsync/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A real-time collaborative whiteboard built with **FastAPI**, **React**, **TypeScript**, **Konva**, **Yjs (CRDT)**, **Redis Pub/Sub**, and **PostgreSQL**. Collaborators draw, place sticky notes, resize shapes, and track live cursors across browser sessions while board state persists via debounced binary CRDT snapshots.

## Tech Stack

| Layer | Choice | Purpose |
|---|---|---|
| Frontend | React 18, TypeScript, Vite | Strict typed UI, Paper & Ink design system |
| Canvas | Konva (`react-konva`) | Interactive shapes, freehand strokes, `Transformer` resize, PNG export |
| Shared State | Yjs (`Y.Doc`, `Y.UndoManager`), `y-protocols/awareness` | Conflict-free merging, per-user undo/redo, live cursors & presence |
| Backend | FastAPI, Python 3.11 | Async REST API + binary WebSocket rooms (`pycrdt`) |
| Scaling & Sessions | Redis (`redis.asyncio`) | Binary cross-instance Pub/Sub + atomic `GETDEL` refresh rotation |
| Database | PostgreSQL 16, SQLAlchemy 2 (async), Alembic | Relational metadata, role permissions, versioned `bytea` snapshots |
| CI & Containers | Docker Compose, GitHub Actions | Reproducible local stack + automated lint, migrations, tests, and build |

## Architecture

```mermaid
flowchart LR
    Browser["React + Konva + Yjs (Browser)"]
    API["FastAPI REST + WebSocket Rooms (pycrdt)"]
    Redis["Redis (Auth Tokens + Binary Pub/Sub)"]
    PG["PostgreSQL (Users, Boards, Links, Binary Snapshots)"]

    Browser -- "HTTPS (JWT)" --> API
    Browser -- "WSS (Binary: Sync / Update / Awareness)" --> API
    API -- "Async SQLAlchemy" --> PG
    API -- "GETDEL + Binary Pub/Sub" --> Redis
```

### How Real-Time Sync Works

1. **Initial Join (`0x00` Sync):** When a client opens a board WebSocket, FastAPI validates the `Origin`, JWT, and `BoardMember` role, releases the database connection immediately, loads the latest `board_snapshots.yjs_state` into `pycrdt.Doc` (if the room isn't already warm), and sends a single binary sync frame.
2. **Incremental Updates (`0x01` Update):** Drawing edits run inside a `"local"` Yjs transaction and emit compact binary deltas. FastAPI drops `0x01` frames from `viewer` sockets, merges valid edits into `pycrdt.Doc`, broadcasts locally, and publishes `[16-byte instance_id + frame]` to Redis Pub/Sub so other server instances converge without echo loops.
3. **Ephemeral Presence (`0x02` Awareness):** Cursor positions (in canvas world coordinates, throttled to `40ms`), active tool states, and selection highlights are relayed across peers and never written to PostgreSQL.
4. **Debounced Snapshots:** Valid edits schedule a PostgreSQL snapshot `2s` after activity settles—and any pending edits flush immediately when the final client disconnects from a room.

## Security & Authorization Design

- **Password & Timing Safety:** Argon2id hashing (`pwdlib`) offloaded from the event loop (`asyncio.to_thread`), plus constant-time dummy verification on unknown emails to prevent account enumeration.
- **Token Rotation:** Short-lived (`15m`) JWT access tokens paired with Redis-backed refresh tokens (`jti`) consumed atomically via `GETDEL` to detect and block replay attacks.
- **IDOR & Role Protection:** Single-board queries join `BoardMember` on `(board_id, user_id)` and return `404` for non-members (preventing board-ID enumeration) and `403` for insufficient roles (`viewer` vs. `editor` vs. `owner`).
- **Share Link Safeguards:** 256-bit `secrets.token_urlsafe(32)` tokens, owner-only management, optional expiration (`410 Gone`), and `ROLE_RANK` checks so existing owners/editors never downgrade when opening a viewer link.
- **WebSocket Hardening:** Explicit `Origin` allowlist, custom close codes (`4401` invalid token, `4403` forbidden/bad origin), `256 KB` frame cap, and server-side rejection of `viewer` mutations.

## API Surface

<details>
<summary>REST & WebSocket endpoints</summary>

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/health`, `/health/db` | Liveness and PostgreSQL readiness checks |
| `POST` | `/auth/register`, `/auth/login` | Account registration and JWT + refresh token login |
| `POST` | `/auth/refresh`, `/auth/logout` | Single-use refresh rotation and token revocation |
| `GET` | `/auth/me` | Current authenticated user profile |
| `GET`, `POST` | `/boards` | List accessible boards (`?include_archived=true`) / create board |
| `GET`, `PATCH`, `DELETE` | `/boards/{board_id}` | Read metadata, rename/archive, or delete (`owner` only) |
| `GET`, `POST`, `DELETE` | `/boards/{board_id}/links` | List, create (`viewer`/`editor`), and revoke invite links |
| `POST` | `/join/{token}` | Join a board via share token |
| `WS` | `/ws/boards/{board_id}?token=<jwt>` | Binary Yjs sync/update/awareness + JSON `ping`/`pong` |

</details>

## Load Test Results

Measured locally via `backend/scripts/load_test.py` against containerized FastAPI + PostgreSQL + Redis (30 incremental binary `pycrdt` updates fanned out across concurrent WebSocket clients in a single room):

| Concurrent Clients | Total Deliveries | Delivery Rate | Elapsed | p50 | p95 | p99 | Max |
|---|---|---|---|---|---|---|---|
| 50 | 1,470 / 1,470 | 100% | 0.64 s | 1.47 ms | 2.72 ms | 3.16 ms | 3.27 ms |
| 100 | 2,970 / 2,970 | 100% | 0.64 s | 2.18 ms | 3.54 ms | 4.28 ms | 6.36 ms |

Reproduce locally:
```powershell
docker compose exec backend python scripts/load_test.py --clients 100 --updates 30
```

## Project Structure

```text
sketchsync/
├── backend/
│   ├── app/
│   │   ├── api/         # REST routers (auth, boards, links)
│   │   ├── ws/          # WebSocket handler & Redis Pub/Sub RoomManager
│   │   ├── core/        # Settings, async SQLAlchemy, Redis, JWT & Argon2 security
│   │   ├── models/      # User, Board, BoardMember, BoardSnapshot, BoardLink
│   │   ├── schemas/     # Pydantic request/response models
│   │   ├── services/    # Auth, board permissions, snapshotting, share links
│   │   └── main.py
│   ├── alembic/         # Async PostgreSQL migrations
│   ├── scripts/         # WebSocket load-test harness
│   ├── tests/           # 20 async pytest integration tests
│   ├── Dockerfile
│   └── Dockerfile.prod
├── frontend/
│   ├── src/
│   │   ├── components/  # BrandMark, RolePill, ToolIcons, BoardSketchPreview
│   │   ├── features/    # auth, boards, editor (Konva canvas, Yjs, ShareDialog)
│   │   ├── lib/         # Single-flight API client, formatting, marker colors
│   │   ├── store/       # Zustand auth store
│   │   ├── styles/      # Paper & Ink CSS tokens and UI primitives
│   │   └── types/       # API and canvas element types
│   ├── Dockerfile
│   ├── Dockerfile.prod
│   └── nginx.conf
├── .github/workflows/ci.yml
└── docker-compose.yml
```

## Local Setup (Docker Compose)

1. Copy the environment template and set your local secrets:
   ```powershell
   Copy-Item .env.example .env
   ```
   Fill in `POSTGRES_PASSWORD`, replace `<your_password>` in `DATABASE_URL`, and set a 32+ character `JWT_SECRET`:
   ```powershell
   python -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

2. Build and start PostgreSQL, Redis, FastAPI, and Vite:
   ```powershell
   docker compose up -d --build
   ```

3. Apply database migrations:
   ```powershell
   docker compose exec backend alembic upgrade head
   ```

4. Open the app at `http://127.0.0.1:5173` (interactive API docs at `http://127.0.0.1:8000/docs`).

## Running Tests & Linting

```powershell
# One-time test database creation
docker compose exec postgres psql -U sketchsync -d postgres -c "CREATE DATABASE sketchsync_test;"

# Backend lint + 20 integration tests
docker compose exec backend ruff check .
docker compose exec backend pytest -v

# Frontend typecheck + production bundle
docker compose exec frontend npm run typecheck
docker compose exec frontend npm run build
```

## Key Engineering Trade-offs

- **CRDT (`Yjs` + `pycrdt`) vs. Operational Transform:** CRDTs allow decentralized merging and offline edits without a central lock server, trading slightly larger binary state metadata for simpler server logic and reliable convergence.
- **Debounced snapshots vs. append-only op logs:** Saving the compacted `pycrdt` state 2 seconds after edits settle keeps board loading `O(1)` regardless of board age, with disconnect flushing to minimize data loss on shutdown.
- **JSON refresh tokens + `GETDEL` vs. `HttpOnly` cookies:** Returning refresh tokens in JSON works reliably across split-domain deployments (e.g., Vercel + Render) without cross-site cookie rejections, while single-use Redis `GETDEL` rotation blocks replay.
- **Konva `<Stage>` vs. DOM/SVG:** Canvas rendering keeps high-point freehand drawing smooth at 60 fps, requiring explicit world-coordinate projection and an overlaid `<textarea>` for text and sticky editing.

## Production Deployment

- **Backend (`backend/Dockerfile.prod`):** Non-root `app` user, production-only dependencies, and dynamic `$PORT` binding for Render/Railway with managed PostgreSQL (Neon/Supabase) and Redis (Upstash). Run `alembic upgrade head` on release and set `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `FRONTEND_URL`, and `CORS_ORIGINS`.
- **Frontend (`frontend/Dockerfile.prod` or Vercel):** Multi-stage Node 22 build served by Nginx with SPA routing fallback (`nginx.conf`); set `VITE_API_URL` to your deployed backend URL.

## License

This project is licensed under the [MIT License](LICENSE).