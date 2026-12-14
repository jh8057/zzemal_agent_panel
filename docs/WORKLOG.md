# Work log

## 2026-12-14

- Repository set up: README, CLAUDE.md, BACKLOG.md, docs/PLAN.md.
- Backlog 1 (skeleton, PR #1): npm workspaces, Vite + React PWA with three tabs and health indicator, Hono server with `/api/health` and static serving, tests, CI.
- PR #1 review fix: the server now loads the repo-root `.env` at start (shell variables still win), so `PORT` from `.env` is honoured.
