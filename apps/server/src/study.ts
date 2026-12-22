import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ActivityEvent } from './events.js';

export type StudyState = 'idle' | 'running' | 'paused';

export type DayTotal = { date: string; ms: number };

export type StudySummary = {
  state: StudyState;
  /** Server time this summary was made, so the iPad can keep a running clock between refreshes. */
  at: string;
  /** Time studied in the current run (start → stop), pauses excluded. */
  runMs: number;
  /** Time since the timer last started or resumed (0 unless running), for the break nudge. */
  segmentMs: number;
  todayMs: number;
  /** Last 7 days, oldest first, today last. */
  week: DayTotal[];
  /** `open`: sessions an agent started over MCP and has not ended yet. */
  ai: { todayMs: number; sessions: number; open: number };
  /** Daily 순공 goal, or null when none is set. */
  goalMs: number | null;
  /** Continuous study before the break nudge (default 50 minutes), or null when the nudge is off. */
  breakMs: number | null;
};

/** Break nudge default and allowed range, in minutes (0 turns it off). */
export const BREAK_DEFAULT_MINUTES = 50;
export const BREAK_MIN_MINUTES = 15;
export const BREAK_MAX_MINUTES = 180;

/** Allowed daily goal, in minutes. */
export const GOAL_MIN_MINUTES = 10;
export const GOAL_MAX_MINUTES = 16 * 60;

type Segment = { start: number; end: number | null };

const DAY = 24 * 3600_000;

/** Local midnight of `d` (the panel server's time zone, which is the owner's on the Mac mini). */
export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const dateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const overlap = (aStart: number, aEnd: number, bStart: number, bEnd: number) => Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));

/** 순공 timer: runs made of segments (a pause closes a segment, resuming opens a new one). Kept in SQLite. */
export class StudyStore {
  private db: DatabaseSync;

  constructor(path: string, private now: () => Date = () => new Date()) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`CREATE TABLE IF NOT EXISTS study_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started TEXT NOT NULL,
      stopped TEXT
    );
    CREATE TABLE IF NOT EXISTS ai_sessions (
      row INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL,
      agent TEXT NOT NULL,
      title TEXT NOT NULL,
      started TEXT NOT NULL,
      ended TEXT,
      summary TEXT
    );
    CREATE TABLE IF NOT EXISTS study_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS study_segments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run INTEGER NOT NULL REFERENCES study_runs(id),
      start TEXT NOT NULL,
      "end" TEXT
    );`);
  }

  state(): StudyState {
    if (this.openSegment()) return 'running';
    if (this.openRun()) return 'paused';
    return 'idle';
  }

  /** Starts a run, or resumes a paused one. Does nothing while running. */
  start(): StudyState {
    const at = this.now().toISOString();
    let run = this.openRun();
    if (!run) run = Number(this.db.prepare('INSERT INTO study_runs (started) VALUES (?)').run(at).lastInsertRowid);
    if (!this.openSegment()) this.db.prepare('INSERT INTO study_segments (run, start) VALUES (?, ?)').run(run, at);
    return this.state();
  }

  pause(): StudyState {
    this.closeSegment();
    return this.state();
  }

  stop(): StudyState {
    this.closeSegment();
    this.db.prepare('UPDATE study_runs SET stopped = ? WHERE stopped IS NULL').run(this.now().toISOString());
    return this.state();
  }

  /** Daily 순공 goal in ms, or null when none is set. */
  goal(): number | null {
    const row = this.db.prepare("SELECT value FROM study_settings WHERE key = 'goal_minutes'").get() as { value: string } | undefined;
    const minutes = row ? Number(row.value) : NaN;
    return Number.isInteger(minutes) && minutes > 0 ? minutes * 60_000 : null;
  }

  /** Sets the daily goal in whole minutes (GOAL_MIN_MINUTES to GOAL_MAX_MINUTES), or clears it with null. False when out of range. */
  setGoal(minutes: number | null): boolean {
    if (minutes === null) {
      this.db.prepare("DELETE FROM study_settings WHERE key = 'goal_minutes'").run();
      return true;
    }
    if (!Number.isInteger(minutes) || minutes < GOAL_MIN_MINUTES || minutes > GOAL_MAX_MINUTES) return false;
    this.db
      .prepare("INSERT INTO study_settings (key, value) VALUES ('goal_minutes', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(String(minutes));
    return true;
  }

  /** Minutes of continuous study before the break nudge, in ms; null when it is turned off. */
  breakAfter(): number | null {
    const row = this.db.prepare("SELECT value FROM study_settings WHERE key = 'break_minutes'").get() as { value: string } | undefined;
    const minutes = row ? Number(row.value) : BREAK_DEFAULT_MINUTES;
    return Number.isInteger(minutes) && minutes > 0 ? minutes * 60_000 : null;
  }

  /** Sets the break nudge in whole minutes (BREAK_MIN_MINUTES to BREAK_MAX_MINUTES), or 0 to turn it off. False when out of range. */
  setBreakAfter(minutes: number): boolean {
    if (!Number.isInteger(minutes) || (minutes !== 0 && (minutes < BREAK_MIN_MINUTES || minutes > BREAK_MAX_MINUTES))) return false;
    this.db
      .prepare("INSERT INTO study_settings (key, value) VALUES ('break_minutes', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(String(minutes));
    return true;
  }

  /** Adds a finished run (one segment), e.g. for the demo's past week. */
  record(start: Date, end: Date) {
    const run = Number(
      this.db.prepare('INSERT INTO study_runs (started, stopped) VALUES (?, ?)').run(start.toISOString(), end.toISOString()).lastInsertRowid,
    );
    this.db.prepare('INSERT INTO study_segments (run, start, "end") VALUES (?, ?, ?)').run(run, start.toISOString(), end.toISOString());
  }

  /**
   * Starts an AI session an agent declared over MCP, or returns the open one with the same id.
   * Pass the agent's own session id (e.g. Claude Code's) so its activity and this session count once.
   */
  startSession(s: { agent: string; title: string; id?: string }): AiSession {
    const id = s.id ?? `panel-${this.now().getTime().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    const open = this.openSession(id);
    if (open) return open;
    // A reused id after session_end starts a new block; the finished one stays as it was.
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO ai_sessions (id, agent, title, started) VALUES (?, ?, ?, ?)')
      .run(id, s.agent, s.title, this.now().toISOString());
    return this.sessionRow(Number(lastInsertRowid))!;
  }

  /** Adds a finished AI session with its own times, e.g. for the demo's past days. */
  recordSession(s: { id: string; agent: string; title: string; started: Date; ended: Date; summary?: string }) {
    this.db
      .prepare('INSERT INTO ai_sessions (id, agent, title, started, ended, summary) VALUES (?, ?, ?, ?, ?, ?)')
      .run(s.id, s.agent, s.title, s.started.toISOString(), s.ended.toISOString(), s.summary ?? null);
  }

  /** Ends the open session with this id. Undefined when none is open. */
  endSession(id: string, summary?: string): AiSession | undefined {
    const open = this.openSession(id);
    if (!open) return undefined;
    this.db.prepare('UPDATE ai_sessions SET ended = ?, summary = ? WHERE row = ?').run(this.now().toISOString(), summary ?? null, open.row);
    return this.sessionRow(open.row);
  }

  /** The open session with this id, if any. */
  openSession(id: string): AiSession | undefined {
    return this.db
      .prepare(`SELECT ${SESSION_COLS} FROM ai_sessions WHERE id = ? AND ended IS NULL ORDER BY row DESC LIMIT 1`)
      .get(id) as AiSession | undefined;
  }

  private sessionRow(row: number): AiSession | undefined {
    return this.db.prepare(`SELECT ${SESSION_COLS} FROM ai_sessions WHERE row = ?`).get(row) as AiSession | undefined;
  }

  /** Sessions that were open at some point since `fromIso`. */
  sessionsSince(fromIso: string): AiSession[] {
    return this.db
      .prepare(`SELECT ${SESSION_COLS} FROM ai_sessions WHERE ended IS NULL OR ended >= ? ORDER BY started`)
      .all(fromIso) as AiSession[];
  }

  summary(events: ActivityEvent[] = []): StudySummary {
    const now = this.now();
    const t = now.getTime();
    const today = startOfDay(now);
    const weekStart = addDays(today, -6);
    const segments = (
      this.db.prepare('SELECT start, "end" FROM study_segments WHERE "end" IS NULL OR "end" >= ?').all(weekStart.toISOString()) as {
        start: string;
        end: string | null;
      }[]
    ).map((r): Segment => ({ start: Date.parse(r.start), end: r.end === null ? null : Date.parse(r.end) }));

    const week: DayTotal[] = [];
    for (let i = 0; i < 7; i++) {
      const from = addDays(weekStart, i);
      const to = addDays(weekStart, i + 1);
      const ms = segments.reduce((sum, s) => sum + overlap(s.start, s.end ?? t, from.getTime(), Math.min(to.getTime(), t)), 0);
      week.push({ date: dateKey(from), ms });
    }

    const run = this.openRun();
    const runMs = run
      ? (this.db.prepare('SELECT start, "end" FROM study_segments WHERE run = ?').all(run) as { start: string; end: string | null }[]).reduce(
          (sum, r) => sum + Math.max(0, (r.end === null ? t : Date.parse(r.end)) - Date.parse(r.start)),
          0,
        )
      : 0;

    const open = this.db.prepare('SELECT start FROM study_segments WHERE "end" IS NULL ORDER BY id DESC LIMIT 1').get() as { start: string } | undefined;
    const segmentMs = open ? Math.max(0, t - Date.parse(open.start)) : 0;

    return { state: this.state(), at: now.toISOString(), runMs, segmentMs, todayMs: week[6].ms, week, ai: aiTime(events, today, now, AI_GAP_MS, this.sessionsSince(addDays(today, -1).toISOString())), goalMs: this.goal(), breakMs: this.breakAfter() };
  }

  /** Every segment that touches [from, to) (open ones end at `now`), oldest first. With no range, every segment. */
  segments(from?: Date, to?: Date): { run: number; start: number; end: number }[] {
    const t = this.now().getTime();
    const rows = (
      from && to
        ? this.db
            .prepare('SELECT run, start, "end" FROM study_segments WHERE start < ? AND ("end" IS NULL OR "end" > ?) ORDER BY start')
            .all(to.toISOString(), from.toISOString())
        : this.db.prepare('SELECT run, start, "end" FROM study_segments ORDER BY start').all()
    ) as { run: number; start: string; end: string | null }[];
    return rows.map((r) => ({ run: r.run, start: Date.parse(r.start), end: r.end === null ? t : Date.parse(r.end) }));
  }

  close() {
    this.db.close();
  }

  private openRun(): number | undefined {
    const row = this.db.prepare('SELECT id FROM study_runs WHERE stopped IS NULL ORDER BY id DESC LIMIT 1').get() as { id: number } | undefined;
    return row?.id;
  }

  private openSegment(): number | undefined {
    const row = this.db.prepare('SELECT id FROM study_segments WHERE "end" IS NULL ORDER BY id DESC LIMIT 1').get() as { id: number } | undefined;
    return row?.id;
  }

  private closeSegment() {
    this.db.prepare('UPDATE study_segments SET "end" = ? WHERE "end" IS NULL').run(this.now().toISOString());
  }
}

/** One block of an AI session; an id that is started again after session_end gets a new row. */
export type AiSession = { row: number; id: string; agent: string; title: string; started: string; ended: string | null; summary: string | null };

const SESSION_COLS = 'row, id, agent, title, started, ended, summary';

/** An open declared session stops counting this long after it started, in case the agent never ends it. */
export const AI_SESSION_MAX_MS = 12 * 3600_000;

/** Activity gaps longer than this end an AI session. */
export const AI_GAP_MS = 10 * 60_000;

/** How far before midnight to read events, so work that started yesterday and ran past midnight counts today. */
export const AI_LOOKBACK_MS = 6 * 3600_000;

/** Start of the events `aiTime` needs for today's totals (ISO, for `EventStore.since`). */
export const aiWindowStart = (now: Date) => new Date(startOfDay(now).getTime() - AI_LOOKBACK_MS).toISOString();

/**
 * When AI sessions were open today, from activity events: per session (or per agent when there is no session id),
 * from the first to the last event, split wherever nothing happened for more than `gapMs`, plus sessions an agent
 * declared with `session_start` / `session_end`.
 * Panel button presses are not AI work and are left out. Spans of different sessions may overlap.
 */
export function aiSpans(
  events: ActivityEvent[],
  dayStart: Date,
  now: Date,
  gapMs = AI_GAP_MS,
  declared: AiSession[] = [],
  /** End of the window to count (default: one day after `dayStart`), for totals over a range. */
  windowEnd?: Date,
): { spans: { start: number; end: number }[]; sessions: number; open: number } {
  const groups = new Map<string, { start: number; end: number }[]>();
  // Sessions an agent declared over MCP count from start to end (or now, up to AI_SESSION_MAX_MS), merged with
  // activity that carries the same session id.
  let open = 0;
  for (const d of declared) {
    const start = Date.parse(d.started);
    const end = d.ended === null ? Math.min(now.getTime(), start + AI_SESSION_MAX_MS) : Date.parse(d.ended);
    if (d.ended === null && now.getTime() < start + AI_SESSION_MAX_MS) open++;
    groups.set(`s:${d.id}`, [...(groups.get(`s:${d.id}`) ?? []), { start, end }]);
  }
  for (const e of events) {
    if (e.agent === 'panel') continue;
    const start = Date.parse(e.time);
    if (!Number.isFinite(start)) continue;
    const end = start + (e.durationMs ?? 0);
    const key = e.session ? `s:${e.session}` : `a:${e.agent}`;
    const list = groups.get(key) ?? [];
    list.push({ start, end });
    groups.set(key, list);
  }
  const spans: { start: number; end: number }[] = [];
  let sessions = 0;
  const from = dayStart.getTime();
  const to = Math.min(windowEnd ? windowEnd.getTime() : from + DAY, now.getTime());
  for (const list of groups.values()) {
    list.sort((a, b) => a.start - b.start);
    let cur: { start: number; end: number } | null = null;
    const flush = () => {
      if (!cur) return;
      const ms = overlap(cur.start, cur.end, from, to);
      if (ms > 0 || (cur.start >= from && cur.start < to)) sessions++;
      if (ms > 0) spans.push({ start: Math.max(cur.start, from), end: Math.min(cur.end, to) });
    };
    for (const iv of list) {
      if (cur && iv.start - cur.end <= gapMs) cur.end = Math.max(cur.end, iv.end);
      else {
        flush();
        cur = { ...iv };
      }
    }
    flush();
  }
  return { spans, sessions, open };
}

/** `aiSpans` as a total: how long AI sessions were open today, and how many. */
export function aiTime(...args: Parameters<typeof aiSpans>): { todayMs: number; sessions: number; open: number } {
  const { spans, sessions, open } = aiSpans(...args);
  return { todayMs: spans.reduce((sum, s) => sum + s.end - s.start, 0), sessions, open };
}
