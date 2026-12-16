import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** `warn`: finished, but not cleanly (a command exited non-zero). The agent usually carries on. */
export type EventStatus = 'running' | 'waiting_approval' | 'ok' | 'warn' | 'error';

/**
 * What a row is. `tool` is a tool call; Claude Code sessions also log the person's request (`prompt`),
 * Claude's answer at the end of a turn (`reply`) and notices such as "waiting for your input" (`notice`).
 */
export type EventKind = 'tool' | 'prompt' | 'reply' | 'notice';

/** One agent tool call, shown as a row on the Activity tab. Updated in place as it progresses. */
export type ActivityEvent = {
  id: number;
  /** ISO time the call started. */
  time: string;
  agent: string;
  tool: string;
  /** Short, human-readable summary of the input (never raw secrets). */
  input: string;
  status: EventStatus;
  result?: string;
  error?: string;
  durationMs?: number;
  /** Defaults to `tool`. */
  kind: EventKind;
  /** Agent session the row belongs to (Claude Code session id), so the iPad can group a conversation. */
  session?: string;
  /** The raw input (e.g. the shell command) when `input` is a plain-language description of it. */
  detail?: string;
};

export type NewEvent = Omit<ActivityEvent, 'id' | 'time' | 'status' | 'kind'> & {
  time?: string;
  status?: EventStatus;
  kind?: EventKind;
};
export type EventPatch = Partial<Pick<ActivityEvent, 'status' | 'result' | 'error' | 'durationMs'>>;

type Row = {
  id: number;
  time: string;
  agent: string;
  tool: string;
  input: string;
  status: EventStatus;
  result: string | null;
  error: string | null;
  duration_ms: number | null;
  kind: EventKind | null;
  session: string | null;
  detail: string | null;
};

const toEvent = (r: Row): ActivityEvent => {
  const e: ActivityEvent = { id: r.id, time: r.time, agent: r.agent, tool: r.tool, input: r.input, status: r.status, kind: r.kind ?? 'tool' };
  if (r.session !== null) e.session = r.session;
  if (r.detail !== null) e.detail = r.detail;
  if (r.result !== null) e.result = r.result;
  if (r.error !== null) e.error = r.error;
  if (r.duration_ms !== null) e.durationMs = r.duration_ms;
  return e;
};

// Long enough for a full approval request (title 200 + detail 1000), so nothing the person decides on is cut.
export const MAX_TEXT = 1500;
const clip = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT - 1)}…` : s);

/** Activity events in SQLite, with in-process listeners for the SSE stream. */
export class EventStore {
  private db: DatabaseSync;
  private listeners = new Set<(e: ActivityEvent) => void>();

  /** `path` is a file path or `:memory:`. */
  constructor(path: string, private now: () => Date = () => new Date()) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      time TEXT NOT NULL,
      agent TEXT NOT NULL,
      tool TEXT NOT NULL,
      input TEXT NOT NULL,
      status TEXT NOT NULL,
      result TEXT,
      error TEXT,
      duration_ms INTEGER
    )`);
    // Columns added after the first release: add them to databases created before.
    const have = new Set((this.db.prepare('PRAGMA table_info(events)').all() as { name: string }[]).map((c) => c.name));
    for (const [name, type] of [['kind', 'TEXT'], ['session', 'TEXT'], ['detail', 'TEXT']] as const) {
      if (!have.has(name)) this.db.exec(`ALTER TABLE events ADD COLUMN ${name} ${type}`);
    }
  }

  add(e: NewEvent): ActivityEvent {
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO events (time, agent, tool, input, status, result, error, duration_ms, kind, session, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        e.time ?? this.now().toISOString(),
        e.agent,
        e.tool,
        clip(e.input),
        e.status ?? 'running',
        e.result === undefined ? null : clip(e.result),
        e.error === undefined ? null : clip(e.error),
        e.durationMs ?? null,
        e.kind ?? 'tool',
        e.session ?? null,
        e.detail === undefined ? null : clip(e.detail),
      );
    return this.emit(Number(lastInsertRowid));
  }

  update(id: number, patch: EventPatch): ActivityEvent | undefined {
    if (!this.get(id)) return undefined;
    this.db
      .prepare(
        `UPDATE events SET status = COALESCE(?, status), result = COALESCE(?, result),
         error = COALESCE(?, error), duration_ms = COALESCE(?, duration_ms) WHERE id = ?`,
      )
      .run(
        patch.status ?? null,
        patch.result === undefined ? null : clip(patch.result),
        patch.error === undefined ? null : clip(patch.error),
        patch.durationMs ?? null,
        id,
      );
    return this.emit(id);
  }

  get(id: number): ActivityEvent | undefined {
    const row = this.db.prepare('SELECT * FROM events WHERE id = ?').get(id) as Row | undefined;
    return row && toEvent(row);
  }

  /** Newest first. */
  list(limit = 50): ActivityEvent[] {
    const n = Math.min(Math.max(Math.trunc(limit) || 50, 1), 500);
    return (this.db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?').all(n) as Row[]).map(toEvent);
  }

  /** Calls still running or waiting for approval, newest first, however old they are. */
  listOpen(limit = 200): ActivityEvent[] {
    return (
      this.db
        .prepare("SELECT * FROM events WHERE status IN ('running', 'waiting_approval') ORDER BY id DESC LIMIT ?")
        .all(limit) as Row[]
    ).map(toEvent);
  }

  /**
   * Every event that started at or after `fromIso` (ISO strings sort by time), oldest first.
   * No limit: it feeds daily totals, which must not stop counting on a busy day.
   */
  since(fromIso: string): ActivityEvent[] {
    return (this.db.prepare('SELECT * FROM events WHERE time >= ? ORDER BY time ASC').all(fromIso) as Row[]).map(toEvent);
  }

  /** What a new client needs: the `limit` newest calls plus every open call, newest first. */
  snapshot(limit = 50): ActivityEvent[] {
    const recent = this.list(limit);
    const ids = new Set(recent.map((e) => e.id));
    return [...recent, ...this.listOpen().filter((e) => !ids.has(e.id))].sort((a, b) => b.id - a.id);
  }

  subscribe(fn: (e: ActivityEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  close() {
    this.listeners.clear();
    this.db.close();
  }

  private emit(id: number): ActivityEvent {
    const e = this.get(id)!;
    for (const fn of this.listeners) fn(e);
    return e;
  }
}
