## Summary

<!-- Briefly describe what this PR changes and why. -->

## Type of Change

- [ ] Feature (`feat`)
- [ ] Bug fix (`fix`)
- [ ] Refactor / Performance (`refactor` / `perf`)
- [ ] Documentation / Tooling (`docs` / `chore` / `ci`)

## Verification

- [ ] Backend lint passes (`docker compose exec backend ruff check .`)
- [ ] Backend tests pass (`docker compose exec backend pytest -v`)
- [ ] Frontend typecheck & build pass (`docker compose exec frontend npm run typecheck && npm run build`)

## Security & Hygiene Checklist

- [ ] No secrets, `.env` values, or personal credentials included in the diff
- [ ] Auth / role checks (`owner`, `editor`, `viewer`) preserved on modified routes or WebSocket handlers
- [ ] Database migrations (if any) tested cleanly with `alembic upgrade head`
