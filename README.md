# zzemal_agent_panel

An iPad "cockpit" for AI agents. A tablet on the desk shows what agents are doing, lets you answer approval requests that agents send to the panel, and runs MCP tools at the press of a button. When idle it becomes a wall dashboard.

> Version 1.0. The planned features are in; ideas left for later are in [BACKLOG.md](BACKLOG.md).

## Try the demo

```bash
npm install
npm run demo   # builds, then serves the panel on http://localhost:8787 with made-up data
```

Demo mode uses a fresh database in a temp folder (nothing is written to `data/`), fills it with a week of 순공 time, two finished AI sessions today and two declared AI sessions with titles and summaries on past days (for the 기록 tab), a 2-hour daily goal, and keeps fake agent activity running. Open it on the iPad at `http://<mac-mini-lan-address>:8787`, or in any browser.

| Panel | Activity |
| --- | --- |
| ![Panel tab: 순공 timer with daily goal and break setting, and Mac quick actions](docs/screenshots/panel.jpg) | ![Activity tab: live sessions](docs/screenshots/activity.jpg) |
| **Prompts (프롬프트)** | **Trackpad** |
| ![Prompts tab: saved prompts to paste into the Mac](docs/screenshots/prompts.jpg) | ![Trackpad tab](docs/screenshots/trackpad.jpg) |
| **기록 (Study log)** | **AI work log** |
| ![기록 tab: month calendar with goal days, streak, a day's runs as 10-minute blocks and its AI session](docs/screenshots/history.jpg) | ![AI work log: the month's AI sessions as Markdown](docs/screenshots/worklog.jpg) |
| **Dashboard** | **나무 (Study tree)** |
| ![Dashboard tab: clock, today's study with the timer button, the day as ten-minute cells, routines](docs/screenshots/dashboard.jpg) | ![나무 tab: a 3D persimmon tree grown from the month's study](docs/screenshots/tree.jpg) |

Screenshots come from `node scripts/screenshots.mjs` against a running demo (needs Playwright). Everything in them is fake data. `node scripts/check-activity-layout.mjs` checks the same way that the Activity tab fits iPad screens (portrait and landscape, light and dark): the page does not scroll, and the 세션 and 대화 columns scroll on their own.

## Set up on your Mac

You need a Mac that stays on, Node 22.13 or newer, and an iPad on the same network. For the trackpad, prompt pasting and media keys you also need the Xcode Command Line Tools (`xcode-select --install`).

1. Get the code and create `.env`:

   ```bash
   git clone https://github.com/jh8057/zzemal_agent_panel.git
   cd zzemal_agent_panel
   npm install
   cp .env.example .env
   openssl rand -hex 24   # prints a random value for PANEL_MCP_TOKEN
   ```

2. In `.env`, replace both `change-me` values: `PANEL_PAIRING_CODE` (your own code, 6 characters or more) and `PANEL_MCP_TOKEN` (the random value). Without a pairing code nothing real happens on the Mac.
3. In [`panel.config.json`](panel.config.json), keep the buttons for apps and pages you use (see [Panel buttons](#panel-buttons-and-mcp-servers)).
4. Build and start. The server runs as long as this Terminal window stays open:

   ```bash
   npm run build && npm start
   ```

5. On the iPad, open `http://<mac-lan-address>:8787` in Safari and enter the pairing code (`ipconfig getifaddr en0` often prints the address; System Settings > Network always shows it). Then Share → Add to Home Screen. To keep the panel on screen, set Auto-Lock to Never and use Guided Access.
6. Use the Trackpad tab once. macOS asks for **Accessibility** permission for the app that runs the server (Terminal, for example): allow it in System Settings > Privacy & Security > Accessibility, then restart the server.
7. Optional: show your agents' work on the 활동 tab. See [Claude Code activity](#claude-code-activity-real-data), [Codex activity](#codex-activity-real-data) and [Panel MCP server](#panel-mcp-server-for-agents).

**Update:** stop the server (Ctrl+C), then run this and reload the iPad:

```bash
git pull && npm install && npm run build && npm start
```

**Back up:** your records are in `data/` (git-ignored). Stop the server and copy that folder somewhere safe. If `PANEL_DB` is set, copy that file too.

## What it does

- **Panel tab**: a 순공 timer, this week's routines, music and volume for the Mac (play / pause, previous, next and a volume slider), then a grid of buttons defined in one config file (focus mode, music, VS Code, Terminal, notes and so on). Each button calls an MCP tool through the panel server.
- **Activity tab**: live agent sessions (SSE): a card per session saying whether it is working, needs you or is done, and a conversation feed (request → steps → answer), plus allow / reject cards when an agent asks through the panel's `request_approval` tool. Claude Code's and Codex's own permission prompts only show as **확인 필요**; answer those on the Mac.
- **Prompts tab (프롬프트)**: a library of prompts you use often. One tap pastes one into the AI's input box on the Mac (Claude Code, a chat window), or pastes and sends it.
- **Trackpad tab**: the iPad as a mouse and keyboard for the Mac.
- **History tab (기록)**: a month calendar shaded by 순공, the study streak, time by activity tag, and each day's runs and AI sessions.
- **Tree tab (나무)**: this month's 순공 as a 3D persimmon tree that grows as you study.
- **Dashboard tab**: clock, today's routines to check off, today's 순공 and AI session time (with progress toward the daily goal when one is set), and the last 7 days. The day is drawn as a ten-minute planner. The iPad falls back to this tab when nobody touches it.

## Architecture

```
iPad (PWA, Guided Access)  --buttons-->  Panel server (Mac mini)  --MCP tool calls-->  MCP servers
                           <---SSE----   Node + Hono, SQLite      <--show_card / request_approval--  Claude agent
```

The panel server is both an MCP **client** (buttons call tools on registered MCP servers) and an MCP **server** (agents call `show_card` / `request_approval` to reach the iPad).

## Stack

Vite + React + TypeScript (PWA) · Node + Hono · official MCP TypeScript SDK · SSE · SQLite. Runs on a home Mac mini on the local network. No paid services.

## Panel buttons and MCP servers

The Panel tab shows the buttons listed in [`panel.config.json`](panel.config.json). Each button runs exactly one MCP tool, written `server/tool`, with fixed `args` from config; the iPad never sends arguments of its own. `GET /api/panel` lists the buttons and `POST /api/actions/:id` runs one and returns a result card (`title`, `status`, `lines`) built from the tool's text output. `icon` is a line icon by name (`moon`, `music`, `code`, `terminal`, `note`, `spark`, `branch`, `globe`, `power`, `calendar`, `gem`) or any emoji.

`servers` says how to reach each MCP server and what buttons may do there:

```json
"servers": {
  "mac": { "builtin": "mac-actions", "allow": ["open_url", "open_app", "run_shortcut"], "targets": { "apps": { "notes": "Notes" } } },
  "lamp": { "command": "node", "args": ["path/to/lamp-server.js"], "env": ["LAMP_HOST"], "allow": ["set_color"] }
}
```

- `allow` is the allow list: a button may only use a tool listed here, checked when the config loads and again on every call.
- `risky` tools need a confirm step: the iPad shows a confirm card, and the server answers `409 needsConfirm` until the call carries `{ "confirm": true }`. Tools that declare the MCP `destructiveHint` annotation are treated as risky too.
- A stdio server (`command`, `args`) is started on first use and stopped when the panel server stops. It gets only `PATH`, `HOME` and the variables named in `env`; put their values in `.env`, never in config.
- `builtin: "mac-actions"` opens things on the Mac without any AI in the loop: tools `open_url`, `open_app` and `run_shortcut` (a macOS Shortcut). Each takes a **name** from the server's `targets` (`urls`, `apps`, `shortcuts`), never a raw URL, path or command, so neither a button nor an agent can open anything that is not listed. URLs must be `http(s)`. On macOS the panel runs `/usr/bin/open <url>`, `/usr/bin/open -a <app>` or `/usr/bin/shortcuts run <name>` with the configured value as a single argument and no shell. It does so only with `PANEL_PAIRING_CODE` set; without it, on other systems, in `npm run demo`, or with `MAC_EXECUTOR=fake`, a fake executor records the press and the card says why nothing happened. Shortcuts named in config must exist in the Shortcuts app.

## Activity

The server stores agent tool calls in SQLite (`data/panel.sqlite`, git-ignored; override with `PANEL_DB`) using Node's built-in `node:sqlite`, so Node 22.13 or newer is needed (Node prints an "experimental" warning for it; that is expected). `GET /api/events` lists recent calls and `GET /api/events/stream` is a Server-Sent Events stream: one `snapshot` (the 50 newest calls plus every call still running or waiting for approval, newest first), then an `event` each time a call starts or changes. Panel button presses are recorded too, as agent `panel`.

The Activity tab groups rows into conversations and fits the screen: approval cards on top (with "승인 대기 N개" next to 실시간 when more than one waits), then two columns, **세션** and **대화** (one above the other in portrait), each scrolling on its own. One card per recent session (or agent) shows its state (**작업 중** working, **확인 필요** needs you, **완료** done, **실패** failed, **대기** idle), the current request and what it is doing now. The 대화 column is a feed of turns: the request, what it is doing now, a summary (time taken, how many edits / commands / reads / web calls, the files it changed, real failures) and the answer. Raw tool calls stay folded under "단계 N개 모두 보기" (plain-language title, raw command in small type, result, duration). Long messages are clamped until tapped. Steps still "running" after 30 minutes count as idle. A normal run shows only real activity (Claude Code hooks, agents using the panel MCP server, button presses). Made-up activity runs only in `npm run demo`.

## Panel MCP server (for agents)

The panel is also an MCP server, at `http://<panel>:8787/mcp` (Streamable HTTP). Agents use these tools:

- `show_card` (`title`, `lines`, `level`: info / ok / warn / error, `agent`): shows a card on top of whatever tab is open. Tap it to close; it also closes after a minute. It is logged in the Activity tab.
- `request_approval` (`title`, optional `detail`, `agent`, `timeout_seconds`, default 300): shows an approval card, jumps the iPad to it, and waits. The result is `{ decision: "allow" | "reject", reason: "ipad" | "timeout" | "cancelled" }`. Only an explicit **허용** on the iPad allows; a timeout or a dropped connection counts as reject. While waiting the server sends progress notifications every 10 seconds, so clients that reset their timeout on progress keep waiting.
- `study_status`: the 순공 timer's state, the current run and today's study and AI session time (minutes in `structuredContent`, one Korean line as text). Read-only.
- `study_start`, `study_pause`, `study_stop` (`agent`): drive the 순공 timer, the same as the buttons on the Panel tab. Each change shows a card on the iPad ("claude: 순공 타이머 시작"), is logged in the Activity tab, and makes the iPad reload the timer at once.
- `study_tag` (`tag` or `null`, `agent`): pick the activity tag the timer counts toward, from the owner's list (`tags` in `study_status`). Shows a card on the iPad and reloads the timer there.
- `study_goal` (`minutes` 10 to 960 or `null`, `agent`): set or clear the daily 순공 goal. Shows a card on the iPad and reloads the timer there, like the buttons.
- `study_break` (`minutes` 15 to 180, or 0 for off, `agent`): set the break reminder interval (쉬는 시간 알림). Shows a card on the iPad and reloads the timer there. `study_status` and these tools also return `breakMinutes` (null when off).
- `study_report` (optional `show_on_ipad`, `agent`): today's 순공 against the average of the past six days, the last 7 days' total, days studied and best day, yesterday's total next to today's, progress toward the daily goal and how many of the last 7 days reached it (`goalDays`), and today's AI session time, as Korean lines plus the numbers. With `show_on_ipad` it also shows the report as a card. Read-only.
- `study_history` (optional `from`, `to` as YYYY-MM-DD, default the last 7 days, at most 62): 순공 per day (time and runs), AI session time, days that reached the daily goal, and the streak, as Korean lines plus the numbers in minutes. Read-only.
- `work_log` (optional `from`, `to` as YYYY-MM-DD, default the last 7 days, at most 62): the AI work log as Markdown (see History below), with the totals in `structuredContent`. Read-only.

- `session_start` (`title`, optional `session`, `agent`) and `session_end` (`session`, optional `summary`, `agent`): mark an AI work session explicitly. It counts in today's AI session time from start to end, through quiet gaps, and the Dashboard shows sessions still open ("진행 중 1"). Pass your own session id (Claude Code's) so the session and its logged activity count once. Ending one shows a card with its length and your summary. A session nobody ends stops counting 12 hours after it started.
- `session_list`: the declared AI sessions still open (newest first, with their ids, and those older than 12 hours marked `stale`) and the ones that ended today, so an agent can find a session to end. Read-only. `session_end` with an unknown id also names the open sessions.

So Claude Code can answer "오늘 얼마나 공부했어?", start the timer when you sit down, or end a session with the day's report.

Set `PANEL_MCP_TOKEN` in `.env`; agents then send `Authorization: Bearer <token>`. Without it the server warns at start and accepts any caller on the network. For example, in Claude Code:

```bash
claude mcp add --transport http panel http://<panel>:8787/mcp --header "Authorization: Bearer <token>"
```

Approval cards on the Activity tab have **허용** / **거부** buttons (`POST /api/approvals/:id` with `{ "decision": "allow" | "reject" }`), for agent requests and for the made-up ones in demo mode.

## Claude Code activity (real data)

Claude Code can send each session's requests, tool calls and answers to the Activity tab through its HTTP hooks. Copy the `hooks` block from [`docs/claude-hooks.example.json`](docs/claude-hooks.example.json) into `~/.claude/settings.json` (all projects) or a project's `.claude/settings.json`, and make `PANEL_MCP_TOKEN` (the same value as in the panel's `.env`) available in the shell that starts Claude Code, for example `export PANEL_MCP_TOKEN=...` in `~/.zshrc`. If Claude Code runs on another machine, use the panel's LAN address instead of `localhost`.

The hooks POST to `POST /api/hooks/claude` (same bearer token as `/mcp`). Rows carry the Claude Code `session_id`, so the iPad can group them:

- `UserPromptSubmit` logs the request (kind `prompt`).
- `PreToolUse` adds a running step (agent `claude · <project folder>`). Its text is Claude's own description of the step when there is one (shell commands, subagents) or a short phrase for file and search tools ("App.tsx 읽기"); the raw command or path is kept as `detail`.
- `PostToolUse` / `PostToolUseFailure` finish it with a one-line result and the duration. A shell command that only exited non-zero ("Exit code 1", e.g. grep finding nothing) is a `warn`, not an error.
- `Notification` logs "Claude needs you" (kind `notice`), which shows the session as **확인 필요**.
- `Stop` logs Claude's last answer (kind `reply`): `last_assistant_message` when Claude Code sends it, otherwise the last main-thread message read from the tail of `transcript_path` (only `.jsonl` files under `~/.claude` are read). It and `SessionEnd` also close steps that never finished. Steps still running after 30 minutes are closed by a sweep every minute.

Full tool outputs and file contents are not stored; requests and answers are kept up to 1500 characters. The panel always answers with an empty 200, so it only watches: it never blocks or changes a tool call, and if the panel is down Claude Code carries on. Calls to the panel's own `show_card` / `request_approval` are skipped because they already log themselves.

## Codex activity (real data)

Codex runs command hooks, not HTTP hooks, so each Codex hook runs [`scripts/codex-hook.mjs`](scripts/codex-hook.mjs), which reads the hook's JSON from stdin and POSTs it to `POST /api/hooks/codex` (same bearer token). It prints nothing and always exits 0, so a panel that is off never blocks Codex. It takes `PANEL_MCP_TOKEN` and `PORT` from its environment, else from the repo's `.env`; `PANEL_URL` overrides the address.

To set it up, copy [`docs/codex-hooks.example.json`](docs/codex-hooks.example.json) to `~/.codex/hooks.json` (or merge its `hooks` block into an existing one), replace `/path/to/zzemal_agent_panel` with the real path, then open Codex, run `/hooks` and trust the new hooks. Codex asks again whenever the hook commands change.

Rows are labelled `codex · <project folder>` and handled like Claude Code's, with these differences: file edits arrive as `apply_patch` and show the patched files ("App.tsx 고치기"); `PermissionRequest` logs "승인을 기다려요" (kind `notice`, **확인 필요**) in place of `Notification`; `Stop` carries the answer itself. Codex's hosted web search does not reach hooks, so it never shows as a step.

## Prompts (프롬프트 보관함)

The 프롬프트 tab keeps prompts you send to AI often ("plan first", "review the diff", "run the tests and fix them"…) as cards. Click the input box on the Mac first (Claude Code in the terminal, a chat window), then on the iPad:

- **붙여넣기** pastes the prompt where the cursor is, so you can add to it before sending.
- **보내기** pastes it and presses Enter.
- **편집** changes or deletes a prompt (deleting asks once more); **새 프롬프트** adds one. Titles are up to 60 characters, prompts up to 4000, line breaks kept.

Each card shows how many times it was used, and each paste is logged on the Activity tab (agent `panel`). Prompts live in the panel database (`prompts` table); a new database starts with five Korean starter prompts.

On the Mac the prompt goes onto the clipboard with `/usr/bin/pbcopy` (fixed path, text on stdin, no shell), and the trackpad helper presses ⌘V (and Enter for 보내기). Pasting keeps line breaks and Hangul intact, where typing key by key would not. It replaces what was on the clipboard. Paste is real exactly when the trackpad is real (macOS, `PANEL_PAIRING_CODE` set, not demo, `TRACKPAD` not `fake`) and needs the same Accessibility permission; without it the prompt is still put on the clipboard and the card says so. Elsewhere nothing reaches the Mac and the card says why.

API: `GET /api/prompts`, `POST /api/prompts` and `PUT /api/prompts/:id` (`{ title, body }`), `DELETE /api/prompts/:id`, `POST /api/prompts/:id/paste` (`{ submit: true }` to press Enter). Paste takes only a stored prompt's id, never text from the request.

## Routines (루틴)

Habits to keep up each week, typed in on the iPad: a name, how often (주 1회 to 주 6회, or 매일) and an optional reminder time. A new database starts with 홈트 (twice a week), 책 읽기 and 다이어리 쓰기 (daily); change or delete them freely.

- **Dashboard**: today's routines as buttons; tap one to check it off, tap again to undo. Once its reminder time passes, a routine lights up ("지금 할 시간이에요") and stays lit until it is done or the day ends. A routine that already reached its weekly target is left out.
- **Panel tab**: one row per routine with a dot per day (Monday first), so a forgotten earlier day this week can be filled in, plus 편집 and 루틴 추가. A weekly routine says "오늘은 꼭 해야 해요" when skipping today would miss the week's target.

The reminder is only on the panel's screen: no sound, and nothing is sent to a phone. Reminder times follow the iPad's clock; days and weeks follow the server's local time. Routines live in the panel database (`routines`, `routine_checks`), at most 20.

API: `GET /api/routines`, `POST /api/routines` and `PUT /api/routines/:id` (`{ title, perWeek, remindAt }`, `remindAt` as `"HH:MM"` or `null`), `DELETE /api/routines/:id`, `PUT /api/routines/:id/days/:date` (`{ done }`, the last 7 days only). Each answers with the whole list.

## Trackpad

The Trackpad tab turns the iPad into a mouse and keyboard for the Mac: one finger moves the pointer, a quick tap clicks, two fingers scroll, a two-finger tap right-clicks. A text field sends typed text, and two rows of buttons send a fixed set of keys (esc, tab, backspace, return, space, arrows) and shortcuts (copy, paste, cut, undo, redo, select all, app switcher, close window). Spotlight (⌘Space) is left out on purpose, so the tab cannot open Spotlight to launch other apps.

Input goes over a WebSocket at `/api/trackpad`, opened only while the tab is on screen. The server accepts only those message types, with pointer moves clamped and text limited to 200 printable characters; it refuses connections from pages on other sites and, with pairing on, from unpaired devices.

On macOS, with `PANEL_PAIRING_CODE` set, input reaches the Mac through a small Swift helper ([`apps/server/native/trackpad-helper.swift`](apps/server/native/trackpad-helper.swift)) that posts pointer, scroll and key events (CGEvent; typed text goes in character by character, so Hangul works). On the first input the server compiles it once into `data/bin/` with `xcrun swiftc` (needs the Xcode Command Line Tools: `xcode-select --install`) and starts it. macOS then asks for **Accessibility** permission for the app that runs the server (Terminal, for example): allow it in System Settings > Privacy & Security > Accessibility and restart the server. The tab shows what is going on (ready, preparing, permission missing). In `npm run demo`, on other systems, without a pairing code or with `TRACKPAD=fake`, a virtual pointer moves in the preview and nothing happens on the Mac.

## Music and volume (음악·음량)

A small card on the Panel tab, under the routines: ⏮ ⏯ ⏭ press the Mac's previous, play / pause and next keys (whatever app is playing: Music, Spotify, YouTube in a browser), and a slider sets the Mac's output volume from 0 to 100. The slider sends the level once it rests for a moment, so a drag is one request.

On the Mac the volume is set with AppleScript (`/usr/bin/osascript -e "set volume output volume N"`, fixed path, no shell), where N is a whole number the server has checked, so no text from the iPad reaches the script; the card reads the level back with `get volume settings`. The media keys go through the trackpad helper, which posts the same system events as the keyboard's play and skip keys and needs the same Accessibility permission. Both are real exactly when the trackpad is real (macOS, `PANEL_PAIRING_CODE` set, not demo, `TRACKPAD` not `fake`). Elsewhere the volume is kept in memory and the card says that nothing reaches the Mac.

API: `GET /api/media` (`{ volume, muted, real, note? }`), `PUT /api/media/volume` (`{ level: 0..100 }`, anything else is 400), `POST /api/media/play`, `/next`, `/previous` (any other key is 400).

## Study mate (순공 timer)

The Panel tab starts with a 순공 timer: 시작 starts a study run, 일시정지 pauses it (paused time does not count), 계속 resumes, 정지 ends the run. Under the clock a row of blocks fills one block per 10 minutes of the run (the current block fills as you go), and each time one fills a short "10분 달성", "20분 달성"… mark appears. The 기록 tab shows each past run with its 10-minute blocks too. After 50 minutes without a pause (change it with 쉬는 시간 알림 on the card: 25, 50 or 90 minutes, or 끔), the card suggests a break: **쉬기** pauses the timer, **계속할게요** hides the note until the next stretch, and any pause starts the count again (`segmentMs` in `GET /api/study` is the time since the last start or resume, `breakMs` the interval or null when off). API: `PUT /api/study/break` with `{ "minutes": 25 }` (15 to 180) or `{ "minutes": 0 }` to turn it off; agents can use `study_break`. The large clock shows the current run; under it are today's total study time and today's AI session time, then yesterday's total ("어제 50분") until today passes it ("어제보다 10분 더"). Runs are stored in SQLite (`study_runs`, `study_segments` in the panel database), so a restart of the server keeps them, and the clock keeps ticking on the iPad between refreshes.

**Activity tags.** Under the clock, pick what the time goes to: 이력서 작성, 개발, 글쓰기 or 책읽기 to begin with. The last tag stays picked, a second tap clears it, and the timer works without one. The Dashboard has the same choice as a small menu. Switching while the timer runs counts the time from then on toward the new tag, in the same run; within a minute of starting it corrects the running time instead. **태그 편집** adds tags (up to 12, 20 characters each) and removes them; time already recorded keeps its tag. The card shows today's time by tag, and 기록 shows it for the day, each run, this week (from Monday) and the month. `study_report` and `study_history` include it too. API: `PUT /api/study/tag` with `{ "tag": "개발" }` or `{ "tag": null }`, `POST` and `DELETE /api/study/tags` with `{ "name": "…" }`.

**Daily goal.** Pick a 하루 목표 (1 to 6 hours, or 없음) on the timer card. A bar under today's total shows how far you are ("목표 2시간 · 75% · 남은 30분") and turns into "목표 2시간 달성" once you reach it. The 기록 calendar marks days that reached the goal with ✓ and counts them for the month (it uses the goal as set now). 공부한 날 also shows the average per day studied. The goal is stored in the panel database (`study_settings`); `study_status` and `study_report` include it, and agents can set it with `study_goal`. API: `PUT /api/study/goal` with `{ "minutes": 120 }` (10 to 960) or `{ "minutes": null }` to clear it.

AI session time is worked out from activity events: for each session (or each agent when an event has no session id), from the first to the last event, split wherever nothing happened for more than 10 minutes. Panel button presses are left out. The Dashboard shows a sheet beside the clock with today's 순공 (or the running clock), today's AI session time and count, and the last 7 days as small bars. API: `GET /api/study`, `POST /api/study/start|pause|stop`; "today" is the server's local day, and work that started before midnight counts for the part after it. Sessions an agent declares with `session_start` / `session_end` (see the panel MCP server) count from start to end.

## History (공부 기록)

The 기록 tab shows one month at a time (‹ › to move). Each day on the calendar is shaded by its 순공 (none, under 30 minutes, under an hour, under two hours, two hours or more) with the minutes written in, and a small dot marks days with AI session time. Above it: this month's total, days studied, and the streak (days in a row with any 순공, counted up to today, or yesterday while today has none yet) with the longest streak ever. Tap a day to see its runs (start, end, length; a run across midnight is split between the days) and its AI session time, with the sessions agents declared (`session_start` / `session_end`) by title, time and summary.

API: `GET /api/study/history?from=YYYY-MM-DD&to=YYYY-MM-DD` (inclusive, at most 62 days, local days of the server). Each day carries `spans`, the exact stretches of 순공 and AI time behind the ten-minute grid, and `start`, the server's midnight the grid counts its hours from.

**AI work log.** The **AI 작업 기록** button next to the month opens that month's AI work (up to today) as Markdown, with 이번 주 and 지난 주 (Monday to Sunday) one tap away for a weekly retro, ready for a portfolio or a retro: totals (AI session time, sessions, days, sessions with a title, 순공 in the same days), then each day with AI time (and that day's 순공, when there was some) and the sessions agents declared with `session_start` / `session_end` (title, agent, time, length, summary). **복사** copies it; over plain http on the LAN, where Safari has no clipboard API, it selects the text for a long-press copy instead. **파일로 저장** downloads it as a `.md` file. API: `GET /api/study/worklog?from=&to=` (same range rules), answering `{ markdown, aiMs, sessions, declared, studyMs, aiDays }`. Agents get the same log with the `work_log` tool.

**Weekly report (지난주 리포트).** On Mondays the greeting under the Dashboard clock becomes one line about last week ("지난주 순공 10시간 55분 · 목표 3일 달성"); tap it for the report. A week without 순공 shows the greeting as usual. The report covers Monday to Sunday: the total next to the week before, each day with ✓ where it reached the goal (as set now), days studied, and time by activity tag. The **지난주 리포트** button in 기록 opens it on any day. It is worked out on the iPad from `GET /api/study/history`.

## Study tree (순공 나무)

The 나무 tab turns the month's 순공 into a 3D persimmon tree (감나무). Every 10 minutes adds four leaves, and the branches grow with them; the tree is full size at 60 hours in a month, and leaves keep coming up to 100 hours. Each day that reached the daily goal hangs one 감: tap it to see the day and its time. Swipe to turn the tree, **처음부터 보기** replays the month from its first day, and ‹ › shows other months. A new tree starts on the 1st. Without a daily goal there are leaves but no fruit. Like the ✓ marks in 기록, fruit uses the goal as it is set now.

It is drawn with Three.js, about 136 kB gzipped, loaded only when the tab is first opened. It draws only while something moves, so a still tree uses no frames, and leaving the tab (or the 3 idle minutes that return to the Dashboard) frees the 3D memory. If Safari drops the 3D picture while the iPad is locked, the tab builds it again. With Reduce Motion on, changes appear at once.

## Look

The screens follow the iPad's appearance setting: light, or dark at night (set Settings → Display & Brightness → Automatic to switch by itself). Each colour has one meaning: orange is 순공, blue is AI, yellow needs you, red failed, green is done. In landscape the tabs are a rail on the left with the time under them; in portrait they are a bar at the bottom.

Two moments are animated, once each: starting the timer spreads orange over its sheet, and every 10 minutes the block (and on the Dashboard the current cell) is stamped with small pieces flying out. They move only with CSS `transform`, so nothing runs in between, and iPadOS Reduce Motion turns them off.

## Dashboard

The Dashboard tab shows a large clock with the date (the iPad's own time zone) and a greeting, beside it today's 순공 with the timer's buttons, AI session time and the last 7 days. While the timer runs that sheet turns orange, so it can be read from across the room. Below is **오늘 하루**, the day as a ten-minute planner: one column per hour, six cells of ten minutes each. 순공 colours a cell orange (pauses stay empty), an open AI session underlines it in blue, and the current cell is outlined. The 기록 tab draws the same grid for any day you tap. It shows only real data: there are no placeholder cards. After 3 minutes without a touch the panel returns to this tab. When a new approval request arrives over the live stream, the panel jumps to the Activity tab and highlights that request, whatever tab is open; requests already waiting when the iPad connects do not pull the screen away.

## Configuration and secrets

### Pairing

Set `PANEL_PAIRING_CODE` in `.env` (6 characters or more). The iPad then shows a "이 기기 연결하기" screen once; after the right code it gets a session cookie (HttpOnly, SameSite=Strict, kept 400 days) and the panel opens. Every iPad route needs that cookie: `/api/*` (except `/api/health`, `/api/pair`, and the agent hooks `/api/hooks/claude` and `/api/hooks/codex`, which have their own bearer token) and the trackpad WebSocket. Five wrong codes in a row lock pairing for a minute. Changing the code signs every device out. Without a code the server warns at start and stays open to the network. `npm run demo` skips pairing.

Machine-specific values (port, LAN address, pairing code) live in `.env` at the repo root, which is git-ignored and loaded when the server starts (variables already set in the shell win). See `.env.example`. Never commit real values.

What the panel may run, who may ask it, and the known gaps are in [docs/SECURITY.md](docs/SECURITY.md).

## Development

```bash
npm install
npm run dev:server   # terminal 1: API on :8787
npm run dev:web      # terminal 2: UI on :5173, proxies /api to :8787
npm test
npm run build && npm start   # one server on :8787 serves the API and the built iPad UI
npm run demo                 # the same, with a throwaway database full of made-up data
```

Regenerate icons with `node scripts/make-icons.mjs`.

See [CLAUDE.md](CLAUDE.md) for conventions and [docs/PLAN.md](docs/PLAN.md) for the original plan.
