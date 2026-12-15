# zzemal_agent_panel

An iPad "cockpit" for AI agents. A tablet on the desk shows what agents are doing, lets you approve risky tool calls, and runs MCP tools at the press of a button. When idle it becomes a wall dashboard.

> Status: early. Built step by step from [BACKLOG.md](BACKLOG.md).

## What it does (planned MVP)

- **Panel tab**: a grid of buttons defined in one config file. Each button calls an MCP tool through the panel server.
- **Activity tab**: a live timeline of agent tool calls (SSE), status cards, and approve / reject cards for risky actions (human in the loop).
- **Dashboard tab**: clock, today's schedule, last night's build results. The iPad falls back to this tab when nobody touches it.

## Architecture

```
iPad (PWA, Guided Access)  --buttons-->  Panel server (Mac mini)  --MCP tool calls-->  MCP servers
                           <---SSE----   Node + Hono, SQLite      <--show_card / request_approval--  Claude agent
```

The panel server is both an MCP **client** (buttons call tools on registered MCP servers) and an MCP **server** (agents call `show_card` / `request_approval` to reach the iPad).

## Stack

Vite + React + TypeScript (PWA) · Node + Hono · official MCP TypeScript SDK · SSE · SQLite. Runs on a home Mac mini on the local network. No paid services.

## Panel buttons and MCP servers

The Panel tab shows the buttons listed in [`panel.config.json`](panel.config.json). Each button runs exactly one MCP tool, written `server/tool`, with fixed `args` from config; the iPad never sends arguments of its own. `GET /api/panel` lists the buttons and `POST /api/actions/:id` runs one and returns a result card (`title`, `status`, `lines`) built from the tool's text output.

`servers` says how to reach each MCP server and what buttons may do there:

```json
"servers": {
  "fake": { "builtin": "fake", "allow": ["briefing", "stop_all"], "risky": ["stop_all"] },
  "lamp": { "command": "node", "args": ["path/to/lamp-server.js"], "env": ["LAMP_HOST"], "allow": ["set_color"] }
}
```

- `allow` is the allow list: a button may only use a tool listed here, checked when the config loads and again on every call.
- `risky` tools need a confirm step: the iPad shows a confirm card, and the server answers `409 needsConfirm` until the call carries `{ "confirm": true }`. Tools that declare the MCP `destructiveHint` annotation are treated as risky too.
- A stdio server (`command`, `args`) is started on first use and stopped when the panel server stops. It gets only `PATH`, `HOME` and the variables named in `env`; put their values in `.env`, never in config.
- `builtin: "fake"` is the Phase 1 MCP server inside the panel server (fake briefing, build status, records, mood lamp, focus timer and stop all), reached over a real MCP connection in memory.

## Activity

The server stores agent tool calls in SQLite (`data/panel.sqlite`, git-ignored; override with `PANEL_DB`) using Node's built-in `node:sqlite`, so Node 22.13 or newer is needed (Node prints an "experimental" warning for it; that is expected). `GET /api/events` lists recent calls and `GET /api/events/stream` is a Server-Sent Events stream: one `snapshot` (the 50 newest calls plus every call still running or waiting for approval, newest first), then an `event` each time a call starts or changes. Panel button presses are recorded too, as agent `panel`.

The Activity tab shows status cards (running, waiting for approval, failed) and a live timeline (time, agent, tool, input summary, result or error, duration). In Phase 1 a fake generator adds a call every few seconds; fake approval requests are rejected after a minute so they do not pile up. Set `FAKE_EVENTS=0` to turn it off.

## Dashboard

The Dashboard tab shows a large clock and date (the iPad's own time zone), today's schedule, last night's build results and a records summary, from `GET /api/dashboard` (fake data in Phase 1, refreshed every 5 minutes). After 3 minutes without a touch the panel returns to this tab. When a new approval request arrives over the live stream, the panel jumps to the Activity tab and highlights that request, whatever tab is open; requests already waiting when the iPad connects do not pull the screen away.

## Configuration and secrets

Machine-specific values (port, LAN address, pairing code) live in `.env` at the repo root, which is git-ignored and loaded when the server starts (variables already set in the shell win). See `.env.example`. Never commit real values.

## Development

```bash
npm install
npm run dev:server   # terminal 1: API on :8787
npm run dev:web      # terminal 2: UI on :5173, proxies /api to :8787
npm test
npm run build && npm start   # one server on :8787 serves the API and the built iPad UI
```

On the iPad: open `http://<mac-mini-lan-address>:8787` in Safari, then Share → Add to Home Screen. Regenerate icons with `node scripts/make-icons.mjs`.

See [CLAUDE.md](CLAUDE.md) for conventions and [docs/PLAN.md](docs/PLAN.md) for the plan.
