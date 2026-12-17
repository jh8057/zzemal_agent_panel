# CLAUDE.md

Rules for Claude sessions working on this repository (usually unattended, overnight).

## How work is done

- Take the **top unchecked item** in `BACKLOG.md`. A nightly run may do **up to 4 items, one PR per item**, in backlog order. Stop early if an item is blocked or checks fail.
- If the previous item's PR is not merged yet, branch the next item from that PR's branch (a stacked PR) and say in the PR description which PR it builds on.
- Code changes go through a **pull request** from a branch named `feat/<short-name>` or `fix/<short-name>`. Do not merge your own PR; the owner reviews in the morning.
- Docs-only changes (`BACKLOG.md`, `docs/`, `README.md`, this file) may be committed straight to `main`.
- When an item's PR is opened, tick it in `BACKLOG.md` with the PR number, and add a line to `docs/WORKLOG.md` (date, item, PR, anything left open).
- If an item is too big, split it in `BACKLOG.md` and do the first part.

## Quality bar

- `npm run typecheck`, `npm test` and `npm run build` must pass before opening a PR. CI runs the same.
- Every new behaviour gets at least one test.
- Phase 1 runs entirely on **fake data**, so everything can be built and tested in the cloud without the Mac mini.
- Keep the README accurate when behaviour changes.

## Safety

- This repository is **public**. Never commit secrets, tokens, real LAN addresses, pairing codes or personal data. Put machine-specific values in `.env` (git-ignored) and document the key in `.env.example` with a placeholder.
- The panel must never run arbitrary shell commands. Buttons may only call MCP tools on an explicit allow list, and risky tools need an approval card first.
- Do not add paid services or external hosting without the owner's yes.

## Layout

- `apps/web`: Vite + React + TypeScript PWA (the iPad UI).
- `apps/server`: Node + Hono server (API, SSE, MCP client and server).
- `docs/`: plan and work log.
