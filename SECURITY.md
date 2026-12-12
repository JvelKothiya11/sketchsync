# Security Policy

## Supported Branches

Security fixes are applied to the `main` branch.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately via GitHub Security Advisories:
https://github.com/JvelKothiya11/sketchsync/security/advisories/new

Include as much detail as possible to reproduce the issue (affected endpoint or component, steps to reproduce, and potential impact).

## Implemented Security Controls

- **Password storage:** Argon2id (`pwdlib[argon2]`) offloaded via `asyncio.to_thread`, with constant-time dummy verification on unknown emails.
- **Session tokens:** Short-lived (`15m`) HS256 JWT access tokens + single-use Redis-backed refresh tokens rotated atomically via `GETDEL`.
- **Authorization:** Membership checks on every single-board REST route (`404` for non-members) and role enforcement (`viewer` / `editor` / `owner`).
- **WebSocket hardening:** Explicit `Origin` allowlist, JWT validation before accepting edits, custom close codes (`4401`, `4403`), `256 KB` frame cap, and server-side rejection of `viewer` updates.
