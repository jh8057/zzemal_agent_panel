# Backlog

Top unchecked item first. One item per night, each as its own PR. Phase 1 uses fake data only.

## Phase 1 (cloud, fake data)

- [ ] 1. Skeleton: npm workspaces with `apps/web` (Vite + React + TS PWA: manifest, icons, full-screen meta, three empty tabs) and `apps/server` (Hono, `/api/health`, serves the built web app). Tests, typecheck and CI.
- [ ] 2. Panel tab (also: load the root `.env` at server start, e.g. Node's `--env-file-if-exists`, so `PORT` from `.env` is honoured; found in PR #1 review): button grid defined in `panel.config.json` (6 buttons: 오늘 브리핑, 야간 빌드 상태, 기록 요약, 무드등, 집중 25분, 모두 멈춤). Pressing a button calls `POST /api/actions/:id`, which runs a fake tool and returns a result card.
- [ ] 3. Activity tab: store events in SQLite, stream them over SSE, show a live timeline (time, agent, tool, input summary, result or error, duration) and status cards (running, waiting for approval, failed). Include a fake event generator.
- [ ] 4. Dashboard tab: clock and date, today's schedule, last night's build results, a records summary slot (all fake data). Return to this tab after a few idle minutes; jump to an approval card when one arrives.
- [ ] 5. MCP client: connect buttons to tools on MCP servers listed in config, with an allow list per button and a confirm step for risky tools.
- [ ] 6. Panel MCP server: expose `show_card` and `request_approval` tools so an agent can show a card on the iPad and wait for allow / reject.
- [ ] 7. Demo mode and docs: one-command demo with fake data, English README with screenshots or GIF, design notes on permissions and security.

## Phase 2 (needs the Mac mini)

- [ ] Run on the Mac mini; pairing code from `.env`; iPad setup (Add to Home Screen, Guided Access).
- [ ] Connect the existing AI dashboard (zzemal_ai_dashboard) via its MCP server or API.
- [ ] ESP32 mood lamp MCP server button; optional small ESP32 status display fed by the same event stream.
- [ ] Optional remote access (private network) after checking cost.
