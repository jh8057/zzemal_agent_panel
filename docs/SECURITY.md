# Permissions and security

Design notes on what the panel may do, who may ask it, and what is still open. The panel runs on a Mac mini at home and is used from an iPad on the same network. It is not meant to be reachable from the internet.

## What the panel may run

- **No shell.** Nothing on the iPad, and nothing an agent sends, becomes a shell command. The server has no route that takes a command line.
- **Buttons call MCP tools on an allow list.** `panel.config.json` names each MCP server and the tools it may call (`allow`). A button whose tool is not on its server's list is refused when the config loads, so a bad config stops the server instead of adding a button.
- **Risky tools ask first.** A tool is risky when the config lists it under `risky`, or when the MCP server marks it with `destructiveHint`. The server answers `409 needsConfirm` until the iPad sends the press again with `confirm: true`, so the confirmation is enforced on the server, not only in the UI.
- **Fail closed.** If the server cannot connect to an MCP server to read its tool hints, the button does not run.
- **Mac quick actions take names, not paths.** The `mac-actions` tools (`open_url`, `open_app`, `run_shortcut`) accept only names listed under `targets` in the config. The iPad never sends a URL, an app path or a shortcut body. On macOS the real executor runs only `/usr/bin/open` and `/usr/bin/shortcuts` through `execFile` (no shell), with the configured value as one argument; values may not start with `-`. It is used only when a pairing code is set; otherwise the executor is fake.

## Pairing

- With `PANEL_PAIRING_CODE` set, every iPad route (`/api/*` except health, pairing and the Claude Code hooks, plus the trackpad WebSocket) answers `401 not_paired` until the device has paired once.
- Pairing (`POST /api/pair`) compares the code in constant time and sets `panel_session`, an HMAC of the code under a random server secret (`data/session-secret`, created on first run, mode 600), so a cookie cannot be computed from a guessed code: HttpOnly (page scripts cannot read it), SameSite=Strict (other sites cannot make the iPad send it), no Secure flag because the panel is plain HTTP on the LAN. Changing the code signs every device out.
- Five wrong codes in a row lock pairing for a minute.
- Without a code the server warns at start and is open to anyone on the network. Real Mac executors should only run with a code set.

## Agents and approvals

- Agents reach the panel through its own MCP server at `/mcp` (`show_card`, `request_approval`) and Claude Code hooks at `/api/hooks/claude`. Both need `Authorization: Bearer <PANEL_MCP_TOKEN>` when that token is set; the server warns at start when it is not.
- Codex hooks reach `/api/hooks/codex` through `scripts/codex-hook.mjs`, with the same bearer token. The script only forwards the hook's JSON; it prints nothing and exits 0, so it never makes a decision for Codex. Codex itself asks the owner to trust each hook command (`/hooks`).
- An approval request waits for a decision on the iPad. Anything not explicitly allowed counts as rejected: a timeout or a cancelled request.
- Text from agents is clipped (1,500 characters) before it is stored or shown.

## Trackpad

- The WebSocket at `/api/trackpad` accepts a fixed set of messages: pointer moves (clamped), clicks, scrolls, a fixed list of keys and shortcuts, and text up to 200 printable characters. Anything else is dropped.
- Connections from pages on other sites are refused (same-origin check), so a web page open elsewhere cannot drive the pointer.
- On macOS, real input goes through a Swift helper that only maps those validated messages to CGEvents (no other commands). It runs only with a pairing code set, and needs Accessibility permission, which macOS grants per app. Without pairing, in demo mode or with `TRACKPAD=fake`, the receiver is a virtual pointer.
- The helper is compiled from the repository's source into `data/bin/` (named by its hash), so an edited source is rebuilt, never a stale binary reused.

## Prompt library

- `POST /api/prompts/:id/paste` pastes only a prompt already stored in the panel database, named by id. It runs `/usr/bin/pbcopy` (fixed path, no arguments, no shell, text on stdin) and then sends ⌘V and optionally Enter through the trackpad helper.
- It is real only where the trackpad is real (macOS, pairing on, not demo), so it adds no new reach: anyone paired could already type the same text on the Trackpad tab. Prompt text refuses control characters other than newline and tab.
- Pasting replaces the Mac clipboard. Prompts are stored in plain text in the panel database; do not save secrets in them.

## Secrets and data

- Machine-specific values (port, LAN address, pairing code, tokens) live in `.env` at the repo root, which is git-ignored. `.env.example` documents each key with a placeholder. The repository is public: real values are never committed.
- Activity and the 순공 timer are stored in SQLite under `data/` (git-ignored). `npm run demo` uses a fresh file in a temp folder instead and fills it with made-up data.

## Known gaps

- **Transport.** Plain HTTP on the LAN. Fine for fake data; for real use, keep it on the home network and consider a local TLS proxy.
- **Real executors.** Mac quick actions and trackpad input are real on macOS, only behind pairing. Anyone who has paired can drive the Mac's pointer and keyboard, so keep the pairing code private.
