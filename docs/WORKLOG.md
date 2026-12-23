# Work log

## 1.0 (2026-12-24, owner asked)

- Version 1.0.0 (PR #55): README setup, update and backup steps for the Mac; Phase 2 leftovers sorted into device checks and ideas for later; the server and its MCP servers report one version. Open: the device checks in `BACKLOG.md`.

## 2026-12-14

- Repository set up: README, CLAUDE.md, BACKLOG.md, docs/PLAN.md.
- Backlog 1 (skeleton, PR #1): npm workspaces, Vite + React PWA with three tabs and health indicator, Hono server with `/api/health` and static serving, tests, CI.
- PR #1 review fix: the server now loads the repo-root `.env` at start (shell variables still win), so `PORT` from `.env` is honoured.

## 2026-12-15

- Backlog 2 (panel buttons, PR #2): `panel.config.json` with 6 buttons, `GET /api/panel`, `POST /api/actions/:id` running fake tools (unknown tools refused with 403), Panel tab grid and result card. Open: risky-tool approval and per-button allow lists wait for item 5.
- Backlog 3 (activity timeline, PR #3, stacked on PR #2): SQLite event store via built-in `node:sqlite` (Node >= 22.13), `GET /api/events`, SSE `/api/events/stream` (snapshot then live events), panel presses logged, fake event generator (`FAKE_EVENTS=0` turns it off), Activity tab with status cards and timeline. Open: approve / reject on waiting cards comes with item 6.
- Backlog 4 (dashboard, PR #4, stacked on PR #3): `GET /api/dashboard` (fake), Dashboard tab with clock, schedule, builds and records; back to the dashboard after 3 idle minutes; jump to the Activity tab and highlight a newly arrived approval request. SSE subscription moved up to `App`. Open: approve / reject buttons (item 6).
- Backlog: added items 7 (Mac quick actions: open a page, an app or a shortcut from a button, no AI) and 8 (iPad as trackpad and keyboard for the Mac) as extras after the MCP work, at the owner's request. Demo and docs moved to item 9. Real Mac executors for both added to Phase 2.
- Backlog: added item 9 (study mate: 순공 timer and today's AI session time) at the owner's request. Demo and docs moved to item 10.

## 2026-12-16

- Backlog 5 (MCP client, PR #5): `servers` in `panel.config.json` with per-server `allow` and `risky` lists, buttons as `server/tool` with fixed args, `McpHub` (lazy connect, 15 s timeout, stdio servers get only named env vars), fake tools moved into an in-process MCP server, confirm step (409 `needsConfirm`) for risky or `destructiveHint` tools with a confirm card on the iPad. Open: "allow list per button" read as one tool with fixed args per button, checked against the server allow list.
- Backlog 6 (panel MCP server, PR #6, stacked on PR #5): `/mcp` Streamable HTTP server with `show_card` and `request_approval` (waits for the iPad; timeout or disconnect = reject; progress every 10 s), optional bearer token `PANEL_MCP_TOKEN`, `POST /api/approvals/:id`, allow / reject buttons and an agent-card overlay on the iPad. Open: PR #6 must be retargeted to `main` after #5 merges (see PR note).
- Backlog 7 (Mac quick actions, PR #7, stacked on PR #6): built-in `mac-actions` MCP server with `open_url`, `open_app`, `run_shortcut` taking only names from config `targets` (http(s) URLs only), fake executor that records calls, three example buttons. Open: real executor is the Phase 2 item.
- Real data (owner's request, outside the backlog order): Claude Code HTTP hooks → Activity tab. `POST /api/hooks/claude` (bearer `PANEL_MCP_TOKEN`) records PreToolUse / PostToolUse / PostToolUseFailure as rows, closes unfinished rows on Stop / SessionEnd, never returns a decision. Example settings in `docs/claude-hooks.example.json`. Open: dashboard and Mac executor are still fake.
- Activity as conversations + redesign (owner's request, outside the backlog order, PR #9): hooks now also log `UserPromptSubmit` (request), `Notification` (needs you) and `Stop` (Claude's answer, from `last_assistant_message` or the transcript tail); steps show Claude's description with the raw command on tap; non-zero exits are `warn`; stale running steps are swept after 30 min. Events got `kind`, `session`, `detail` columns (old databases upgraded in place). Activity tab: session cards + request → steps → answer feed. Whole UI restyled ("night console": self-hosted IBM Plex Sans KR / Mono + Instrument Serif via @fontsource, floating tab dock). Open: Claude's answer text depends on the transcript format, which Claude Code may change.
- PR #9 follow-up (owner's feedback): fonts switched to Pretendard (dynamic subset, self-hosted); dashboard header text hidden (screen readers only) and the clock rebuilt large and centred; Activity turns now show a summary (now doing, time, counts by kind of work, edited files, real failures) instead of every tool call, which fold under a toggle; old raw rows are shown as phrases ("명령 실행").

## 2026-12-17

- Backlog 8 (trackpad and keyboard, PR #10): Trackpad tab (one-finger move, tap click, two-finger scroll and right click, text field, fixed key and shortcut buttons, pointer preview), `/api/trackpad` WebSocket via `ws` on the Node upgrade event (`@hono/node-ws` does not support Hono 5), strict message validation, same-origin check, fake receiver with a virtual pointer. Open: real input injection is the Phase 2 item, behind the pairing code.
- Backlog 9 (study mate, PR #11, stacked on #10): 순공 timer on the Panel tab (start / pause / resume / stop, SQLite runs and segments, kept across restarts), Dashboard strip (today's 순공 or the running clock, AI session time and count, 7-day bars), AI session time from activity events (per session or agent, 10-minute gaps split, panel presses left out). Open: explicit session start / end through MCP is not done yet.
- Backlog 10 (demo mode and docs, PR #12, stacked on #11): `npm run demo` (temp database seeded with a week of 순공 and two AI sessions, fake activity on), README demo section with four tab screenshots (JPEG, made by `scripts/screenshots.mjs`), `docs/SECURITY.md` on permissions and open gaps. Open: iPad routes have no auth until pairing (Phase 2); real Mac executors must wait for it.

## 2026-12-18

- Nightly run: Phase 1 backlog is empty and every Phase 2 item needs the Mac mini, the iPad, hardware or an owner decision, so nothing was built. Open PRs: none. Idea for the owner: split the pairing code out of the first Phase 2 item, since iPad route auth can be built and tested on fake data.

## 2026-12-17 (owner's direction: make it real)

- Backlog R1 (PR #13): new "Make it real" section in the backlog (R1 to R6). Removed the fake MCP server and its six buttons, the made-up dashboard cards and `/api/dashboard`, and `FAKE_EVENTS` (made-up activity now runs only in `npm run demo`). Panel buttons are Mac actions only. Open: the Mac executor is still fake until R3.
- Backlog R2 (PR #14, stacked on #13): pairing. `PANEL_PAIRING_CODE` → `POST /api/pair` sets an HMAC session cookie (HttpOnly, SameSite=Strict); every iPad route and the trackpad WebSocket need it; 5 wrong codes lock for a minute; pairing screen in the web app; demo skips it. Open: plain HTTP on the LAN (no TLS).
- Backlog R3 (PR #15, stacked on #14): real Mac quick actions on macOS (`open`, `open -a`, `shortcuts run` via execFile, no shell), only with pairing on and outside demo; fake executor says why it did nothing. Open: not run on a real Mac yet (cloud is Linux).
- Backlog R4 (PR #16, stacked on #15): real trackpad on macOS through a Swift helper (CGEvent; compiled once with `xcrun swiftc` into `data/bin/`), only with pairing on; the tab says whether input is real and what is missing. Open: the Swift helper has not been compiled or run yet (no Swift in the cloud); first run on the Mac needs Accessibility permission.
- Backlog R5 (PR #17, stacked on #16, nightly run 2026-12-19): panel MCP server gets `study_status`, `study_start`, `study_pause`, `study_stop` and `study_report` (today vs the past six days' average, 7-day total, best day, AI session time; optional card on the iPad). Agent changes show a card, are logged as activity and make the iPad reload the timer. Open: nothing.
- Backlog R6 (PR #18, stacked on #17, nightly run 2026-12-19): `session_start` / `session_end` on the panel MCP server, stored in `ai_sessions` (same SQLite file). A declared session counts from start to end through quiet gaps, merges with activity carrying the same session id, stops counting 12 h after start if never ended; `ai.open` shows on the Dashboard strip ("진행 중 N"); ending shows a card with length and summary. Open: nothing.

## 2026-12-20

- Backlog R7 (PR #19): 기록 tab with a month calendar shaded by 순공, this month's total, days studied, current and longest streak, and per-day runs (split at midnight) and AI sessions with declared titles and summaries; `GET /api/study/history`. Tab labels no longer wrap with five tabs. Open: nothing.
- Backlog R8 (PR #20, stacked on #19): timer card fills one block per 10 minutes of the run, with a 4-second "N분 달성" mark each time one fills (none when opened mid-run or while paused); 기록 tab draws each run as blocks; runs over 3 hours show "+N". Open: nothing.
- R9 (PR #21, stacked on #20; it merged into the #20 branch, so PR #22 brings it to main; small improvement picked by the nightly run): demo seeds two declared AI sessions on past days; `StudyStore.recordSession`. Open: README screenshots retaken in the follow-up screenshot PR.
- R10 (PR #24, owner's choice in a project thread): 프롬프트 tab, a prompt library with five starter prompts; 붙여넣기 / 보내기 put a stored prompt into the Mac's focused input box (pbcopy + ⌘V through the trackpad helper, Enter for 보내기), real only where the trackpad is real; `/api/prompts` CRUD and paste, logged on the Activity tab. Open: not run on a real Mac yet; pasting replaces the Mac clipboard.
- Backlog R11 (PR #25, evening run on the owner's ask): daily 순공 goal in `study_settings`; timer card progress bar and picker; 기록 calendar ✓ and "목표 N시간 달성 N일" (judged by the goal as set now); goal in MCP status and report; demo sets 2 hours. Open: nothing.
- Backlog R12 (PR #26, stacked on #25, base main so it cannot merge into the #25 branch): AI work log as Markdown (`workLog`, `GET /api/study/worklog`, `work_log` MCP tool); 기록 tab panel with 복사 (selects the text when there is no clipboard API over plain http) and .md download. Open: nothing.
- Backlog R13 (PR #27, stacked on #26, base main): break nudge at 50 minutes without a pause (`segmentMs` in the summary). Open: the 50 minutes are fixed; make it a setting if the owner wants.

## 2026-12-21

- R14 (PR #28, stacked on #27, nightly run): goal bar and "목표 N시간 · N%" on the Dashboard strip. Open: nothing.
- R15 (PR #29, stacked on #28): `study_goal` MCP tool with card and activity row. Open: nothing.
- R16 (PR #30, stacked on #29): shared server `format.ts`; goal text "2시간" instead of "2시간 0분". Open: six stacked PRs (#25 to #30) wait for review; merge them in order.

## 2026-12-22

- R17 (PR #31, nightly run): work log range buttons (month, this week, last week; Monday first). Open: nothing.
- R18 (PR #32, stacked on #31): break nudge interval setting in `study_settings` (`break_minutes`, default 50, 0 = off), picker on the timer card. Open: nothing.
- R19 (PR #33, stacked on #32): seven README screenshots retaken; the work log text box is capped at 32vh so its buttons clear the tab bar on an iPad in landscape. Open: nothing.

## 2026-12-22 (extra run, 09:30 KST, owner asked)

- Fixed the Codex finding on #32 (break reminder dismissal kept across an interval change) before #31 to #33 merged.
- R20 (PR #35): `study_break` MCP tool. Open: nothing.
- R21 (PR #36): day's 순공 in the AI work log headings. Open: nothing.
- R22 (PR #37, stacked on #35): goal days of the last 7 in `study_report`. Open: merge #35 first.
- PR #34 (routines, other thread) is open; these PRs do not touch its files.
- R23 (PR #34, from the owner's request): routines with a weekly target, day checks and an on-screen reminder (`routines`, `routine_checks`). Open: TickTick and calendar as sources wait for the owner; README screenshots do not show routines yet.

## 2026-12-22 (second extra run, 10:30 KST, owner asked)

- R24 (PR #38): `study_history` MCP tool. Open: nothing.
- R25 (PR #39): average per study day on the 기록 tab. Open: nothing.
- R23 is left to the routines PR #34 (other thread).

## 2026-12-22 (third extra run, 11:15 KST, owner asked)

- Server only, so it stays clear of the panel redesign thread and PR #34.
- R26 (PR #40, stacked on #38): shared `weekday()` in `format.ts`. Open: merge #38 first.
- R27 (PR #41, stacked on #40): `session_list` MCP tool. Open: merge #38, #40, #41 in order.
- Idea held back for the redesign: a "어제 50분 / 어제보다 10분 더" note on the timer card.

## 2026-12-22 (redesign, owner asked)

- R28 (PR #42, stacked on #34, includes #39): every screen redesigned as a ten-minute planner, light and dark; `spans` in `/api/study/history`; timer buttons on the Dashboard. Open: check on the real iPad; an icon already on the Home Screen keeps the old picture until it is added again.
- R29 (PR #43): start and 10-minute effects, CSS only. Three.js was measured and left out: about 137 kB gzipped on top of 86 kB, and 2 to 3 dropped frames on first show. Open: check on the real iPad.
- R30 (PR #45, first merged as #44 into the #43 branch): 나무 tab, a 3D tree from the month's study history. Checked in a browser without a GPU: no frames while still, a lost 3D context is rebuilt, 18 reopenings in a row work. Open: smoothness and lock / unlock on the real iPad.

## 2026-12-22 (fourth extra run, 20:20 KST, owner asked)

- First run under the new rules: one PR to main per run, no PR notifications, big features go to new threads.
- R31 and R32 (PR #46): yesterday comparison on the timer card; `session_end` names open sessions on a wrong id. Open: nothing.

## 2026-12-23 (owner asked, interactive)

- Panel buttons: 집중 모드 (a Shortcut the owner will not use) replaced by 캘린더, GitHub replaced by Obsidian; new line icons `calendar` and `gem`. Trackpad: Spotlight (⌘Space) removed from the tab, the server allow list and the Swift helper. Starter prompts replaced by the seven the owner uses most (picked from recent conversations). Open: README screenshots still show the old buttons and prompts.

## 2026-12-23 (owner asked, interactive, second PR)

- Codex on the Activity tab: `POST /api/hooks/codex` and `scripts/codex-hook.mjs` (Codex has command hooks only); rows `codex · <folder>`, `apply_patch` shown as file edits, `PermissionRequest` as 확인 필요. Example config in `docs/codex-hooks.example.json`. Open: install into `~/.codex/hooks.json` and trust it in Codex `/hooks`; check with a real Codex session.

## 2026-12-23 (nightly run, 02:05 KST)

- R33 and R34 (PR #50): the Activity tab fits the screen (the 대화 heading had a -36px margin that put it under the approval cards; the whole page scrolled). 세션 and 대화 now scroll on their own; `scripts/check-activity-layout.mjs` checks iPad sizes in light and dark. README screenshots retaken. Open: the owner gave no screenshot, so the fix is from the demo; check on the real iPad.

## 2026-12-23 (extra run, 07:40 KST, owner asked)

- R35 and R36 (PR #51): waiting-approval count on the Activity tab; yesterday in `study_report`. Open: nothing.

## 2026-12-23 (owner asked, interactive, activity tags)

- R37 (PR #52): activity tags for 순공. A tag is stored by name on each study segment, so removing one never changes the past; older databases get the new column on start. Open: time recorded before this has no tag, and past runs cannot be retagged yet.

## 2026-12-24 (nightly)

- R38 (PR #53): music and volume on the Panel tab (⏮ ⏯ ⏭ and a 0 to 100 slider). Volume through `osascript`, media keys through the trackpad helper; fake in demo and in the cloud. Open: not tried on the real Mac yet (the Swift change was not compiled here); the PR lists what to check.

## 2026-12-24 (owner asked, interactive, weekly report)

- R39 (PR #54): 지난주 리포트, on the Dashboard on Mondays and in 기록 any day. Web only, from the existing history API. Open: time recorded before activity tags (PR #52) shows as 태그 없음.
