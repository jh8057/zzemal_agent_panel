# Backlog

What was built, in order, and what is left. Version 1.0 closed the planned work on 2026-12-24.

## Phase 1 (cloud, fake data)

- [x] 1. (PR #1) Skeleton: npm workspaces with `apps/web` (Vite + React + TS PWA: manifest, icons, full-screen meta, three empty tabs) and `apps/server` (Hono, `/api/health`, serves the built web app). Tests, typecheck and CI.
- [x] 2. (PR #2) Panel tab: button grid defined in `panel.config.json` (6 buttons: 오늘 브리핑, 야간 빌드 상태, 기록 요약, 무드등, 집중 25분, 모두 멈춤). Pressing a button calls `POST /api/actions/:id`, which runs a fake tool and returns a result card.
- [x] 3. (PR #3) Activity tab: store events in SQLite, stream them over SSE, show a live timeline (time, agent, tool, input summary, result or error, duration) and status cards (running, waiting for approval, failed). Include a fake event generator.
- [x] 4. (PR #4) Dashboard tab: clock and date, today's schedule, last night's build results, a records summary slot (all fake data). Return to this tab after a few idle minutes; jump to an approval card when one arrives.
- [x] 5. (PR #5) MCP client: connect buttons to tools on MCP servers listed in config, with an allow list per button and a confirm step for risky tools.
- [x] 6. (PR #6) Panel MCP server: expose `show_card` and `request_approval` tools so an agent can show a card on the iPad and wait for allow / reject.
- [x] 7. (PR #7) Mac quick actions (extra, no AI in the loop): a small `mac-actions` MCP server with fixed tools `open_url`, `open_app` and `run_shortcut` (macOS Shortcuts by name). Only URLs, apps and shortcuts named in config may run; never arbitrary shell or scripts. Panel buttons use it through the item 5 allow list. Phase 1: a fake executor that records what would run; real macOS calls come in Phase 2.
- [x] 8. (PR #10) Trackpad and keyboard (extra): a Trackpad tab where the iPad works as a mouse and keyboard for the Mac (move, tap to click, two-finger scroll and right click, a text field that sends keys, a few shortcut keys). Events go over a WebSocket and only while the tab is open. Phase 1: a fake receiver that logs the input and a test page that shows the pointer; real input injection on the Mac comes in Phase 2.
- [x] 9. (PR #11) Study mate (extra): a 순공 timer with start / pause / stop on the Panel tab and a large running clock on the Dashboard, today's total and a simple week view, sessions stored in SQLite and kept across restarts. Also show today's AI session time: how long agent sessions were open, worked out from activity events (first to last event per agent, with gaps over 10 minutes splitting a session), and later from explicit session start / end events sent through the item 6 MCP server. Phase 1 uses the fake event generator.
- [x] 10. (PR #12) Demo mode and docs: one-command demo with fake data, English README with screenshots or GIF, design notes on permissions and security.

## Make it real (owner's direction, 2026-12-17)

Goal: something the owner can use every day instead of a demo. Direction: study mate + helper for controlling the Mac + AI work worth showing in a portfolio. Fake data stays only in `npm run demo`.

- [x] R1. (PR #13) Remove fake data from normal runs: drop the fake MCP server and its six buttons, the made-up dashboard cards (schedule, builds, records) and `/api/dashboard`, and run the fake activity generator only in demo mode. Panel buttons become real Mac actions.
- [x] R2. (PR #14) Pairing: when `PANEL_PAIRING_CODE` is set, the iPad enters it once and gets a session cookie; every iPad route (`/api/*` except hooks, and the trackpad WebSocket) needs it. Required before real executors are turned on.
- [x] R3. (PR #15) Real Mac quick actions: `open` for URLs and apps and `shortcuts run` for Shortcuts on macOS (fixed argv, no shell), fake executor kept for tests and other systems.
- [x] R4. (PR #16) Real trackpad on macOS: a helper that posts pointer, scroll and key events (needs Accessibility permission), fake receiver kept for tests and other systems.
- [x] R5. (PR #17) Study tools for agents: `study_status`, `study_start`, `study_stop` and a daily report on the panel MCP server, so Claude Code can read and drive the 순공 timer (AI part for the portfolio).
- [x] R6. (PR #18) Explicit AI session start / end through the panel MCP server (from item 9).
- [x] R7. (PR #19) Study history tab (owner chose it, 2026-12-19): a new tab with 순공 per day (list of runs with start, end and length), a month calendar shaded by study time, the current and longest streak of days studied, and AI session time per day with session titles and summaries. Server: `GET /api/study/history?from=&to=`.
- [x] R8. (PR #20) 10-minute marks while studying (owner's idea, 2026-12-19): while the 순공 timer runs, fill one block per 10 minutes on the timer card (like a progress strip of 10-minute blocks) and show a short "10분 달성" style mark each time one fills; the history tab shows each run as its 10-minute blocks.
- [x] R9. (PR #21, merged into the #20 branch; recovered in PR #22) Small: demo seeds declared AI sessions with titles and summaries on past days, so the 기록 tab shows them (picked by the nightly run).
- [x] R10. (PR #24) Prompt library (owner chose it, 2026-12-20, as a feature that helps use AI better): a 프롬프트 tab with saved prompts as cards (add, edit, delete, use count, five starter prompts). 붙여넣기 pastes one into the Mac's focused input box (pbcopy + ⌘V through the trackpad helper), 보내기 also presses Enter. Server: `/api/prompts` CRUD and `POST /api/prompts/:id/paste`.
- [x] R11. (PR #25) Daily 순공 goal (owner asked for more PRs, 2026-12-20): pick a goal on the timer card, see progress and 달성, ✓ on 기록 calendar days that reached it; `PUT /api/study/goal`; goal in `study_status` / `study_report`.
- [x] R12. (PR #26, stacked on #25) AI work log export (owner's pick on the next-feature card): a month's AI sessions as Markdown from the 기록 tab (copy or .md), `GET /api/study/worklog`, `work_log` MCP tool.
- [x] R13. (PR #27, stacked on #26) Break nudge: after 50 minutes without a pause, the timer card suggests a break (쉬기 pauses, 계속할게요 hides until the next 50).
- [x] R14. (PR #28, stacked on #27) Small (nightly run 2026-12-21): the Dashboard strip shows today's progress toward the daily goal.
- [x] R15. (PR #29, stacked on #28) Small: `study_goal` MCP tool so agents can set or clear the daily goal (card on the iPad, activity row, timer reloads).
- [x] R16. (PR #30, stacked on #29) Cleanup: one server `format.ts` (`duration`, `goalLabel`, `hm`) instead of copies; goal lines read "2시간" like the iPad.
- [x] R17. (PR #31) Small (nightly run 2026-12-22): 이번 주 and 지난 주 ranges next to the month in the AI work log, for a weekly retro.
- [x] R18. (PR #32, stacked on #31) Small: break nudge interval as a setting (25, 50 or 90 minutes, or off), `PUT /api/study/break`.
- [x] R19. (PR #33, stacked on #32) Docs: retake README screenshots (prompts tab and AI work log added); work log buttons kept above the tab bar in landscape.
- [x] R20. (PR #35) Small (extra run 2026-12-22, owner asked): `study_break` MCP tool so agents can set the break reminder interval; study tools return `breakMinutes`.
- [x] R21. (PR #36) Small: each day's 순공 next to its AI time in the AI work log.
- [x] R22. (PR #37, stacked on #35) Small: `study_report` says how many of the last 7 days reached the daily goal (`goalDays`).
- [x] R23. (PR #34) Routines (owner's idea, 2026-12-22): weekly habits typed in on the iPad (홈트 twice a week, 책 읽기, 다이어리), checked off on the Dashboard or per day on the Panel tab, lit up after a reminder time. `/api/routines`.
- [x] R24. (PR #38) Small (second extra run 2026-12-22, owner asked; R23 is the routines PR #34): `study_history` MCP tool, 순공 and AI time per day for agents.
- [x] R25. (PR #39) Small: 공부한 날 on the 기록 tab shows the average per day studied.
- [x] R26. (PR #40, stacked on #38) Cleanup (third extra run 2026-12-22, owner asked; server only while the panel redesign is open): one `weekday()` in the server's `format.ts`.
- [x] R27. (PR #41, stacked on #40) Small: `session_list` MCP tool, open AI sessions (stale ones marked) and those ended today.
- [x] R28. (PR #42, stacked on #34, includes #39) Redesign of every screen (owner asked, 2026-12-22): ten-minute planner look with light and dark themes, a side rail instead of the floating dock, today as a ten-minute grid on the Dashboard and in 기록, timer buttons on the Dashboard.
- [x] R29. (PR #43) Effects (owner's pick after trying a test page, 2026-12-22): orange spreads when the timer starts, a stamp each 10 minutes. CSS only. Left out: the goal wave (the owner did not like it) and Three.js; use 3D later only where it means something, and without stutter.
- [x] R30. (PR #45, first merged as #44 into the #43 branch) 순공 나무 (owner's pick after trying a test page, 2026-12-22): a 나무 tab with a 3D persimmon tree grown from the month's 순공, four leaves per 10 minutes and a 감 for each goal day, a new tree each month. Three.js, loaded only on that tab.
- [x] R31. (PR #46) Small (fourth extra run 2026-12-22, owner asked; one PR per run from now on): the timer card shows 어제 50분 until today passes yesterday, then 어제보다 10분 더.
- [x] R32. (PR #46) Small: `session_end` with an unknown id names the open sessions.
- [x] R33. (PR #50) Fix (owner reported, 2026-12-23): on the Activity tab the 대화 (conversation feed) and 실시간 (live) panels are sized wrong, the layers look broken. Reproduce on iPad sizes in portrait and landscape, light and dark, with `npm run demo` and `node scripts/screenshots.mjs`; make both panels fit the screen and scroll on their own, and add a test or screenshot check for it. Owner gave no screenshot: if the cause is unclear, note what was checked in the PR.
- [x] R34. (PR #50) Small (nightly run 2026-12-23): retake README screenshots with the new panel buttons and starter prompts.
- [x] R35. (PR #51) Small (extra run 2026-12-23 morning, owner asked): "승인 대기 N개" next to 실시간 when more than one approval waits.
- [x] R36. (PR #51) Small: `study_report` adds yesterday's 순공 next to today's (`yesterdayMinutes`).
- [x] R37. (PR #52) Activity tags for 순공 (owner's pick, 2026-12-23): 이력서 작성, 개발, 글쓰기, 책읽기 to start with, add and remove on the timer card; time by tag on the timer card, in 기록 (day, run, week, month) and in `study_report` / `study_history`; `study_tag` MCP tool.
- [x] R38. (PR #53) Volume and playback (owner's pick, 2026-12-23): on the Panel tab, a slider to set the Mac's output volume and buttons for play/pause, previous and next track. Server: allow-listed actions only (no free shell): volume as a number 0 to 100, media keys. Built and tested on fake data with a fake executor; the PR says what to check on the real Mac (AppleScript `set volume output volume`, media keys through the trackpad helper, Accessibility permission).
- [x] R39. (PR #54) Weekly report (owner asked, 2026-12-24): last week's 순공, time by activity tag and goal days; one line on the Dashboard on Mondays, 지난주 리포트 in 기록 on any day.

## 1.0 (2026-12-24)

The planned features are done, so the project stops here (owner's choice). Nothing below is scheduled; pick something up only when it is missed in daily use.

### Check on the real Mac and iPad (owner)

- [ ] Setup from the README: pairing, Home Screen icon, Guided Access.
- [ ] Mac control (R3, R4, R10, R38): buttons, trackpad and typing, prompt pasting, volume and media keys.
- [ ] Screens (R28 to R30, R33, R37): the redesign, the start and 10-minute effects, the 나무 tab after lock / unlock, the 활동 tab, tags.
- [ ] A Codex session on the 활동 tab.

### Ideas for later

- Start the server with the Mac, and back up `data/` automatically.
- Fix a 순공 time or its tag afterwards (forgot to start, stop or pick a tag).
- Today's to-dos and a D-day on the Dashboard.
- Edit the panel buttons on the iPad instead of in `panel.config.json`.
- Approve Claude Code's own permission prompts on the iPad.
- Connect the existing AI dashboard (zzemal_ai_dashboard) through MCP or its API.
- ESP32 mood lamp button, or a small status display.
- Access from outside the home network, after checking cost and security.

Decided against: TickTick or calendar import for routines (owner's choice, 2026-12-22).
