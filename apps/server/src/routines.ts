import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { addDays, dateKey, startOfDay } from './study.js';

export type RoutineInput = {
  title: string;
  /** Days per week to do it: 1 to 7 (7 is every day). */
  perWeek: number;
  /** "HH:MM" on the iPad's own clock, after which it asks for the routine, or null for no reminder. */
  remindAt: string | null;
};

/**
 * `done`: done today. `met`: this week's target is reached. `last`: every day left this week is needed,
 * so skipping today misses the target. `due`: still to do this week.
 */
export type RoutineState = 'done' | 'met' | 'last' | 'due';

export type Routine = RoutineInput & {
  id: number;
  state: RoutineState;
  /** Days done this week. */
  count: number;
  /** This week, Monday first. */
  days: { date: string; done: boolean }[];
};

export type RoutineList = { today: string; routines: Routine[] };

export const MAX_ROUTINE_TITLE = 40;
export const MAX_ROUTINES = 20;
/** How far back a missed check can still be filled in (today included). */
export const CHECK_DAYS = 7;

/** Routines a new database starts with: the owner's own examples. Every one can be changed or deleted. */
export const STARTER_ROUTINES: RoutineInput[] = [
  { title: '홈트', perWeek: 2, remindAt: '19:00' },
  { title: '책 읽기', perWeek: 7, remindAt: '21:00' },
  { title: '다이어리 쓰기', perWeek: 7, remindAt: '22:00' },
];

/** Checks a routine from the iPad. Returns the cleaned fields or a Korean reason. */
export function parseRoutineInput(raw: unknown): ({ ok: true } & RoutineInput) | { ok: false; error: string } {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const title = typeof o.title === 'string' ? o.title.replace(/\s+/g, ' ').trim() : '';
  if (!title) return { ok: false, error: '루틴 이름을 적어 주세요' };
  if (title.length > MAX_ROUTINE_TITLE) return { ok: false, error: `이름은 ${MAX_ROUTINE_TITLE}자까지예요` };
  const perWeek = o.perWeek;
  if (typeof perWeek !== 'number' || !Number.isInteger(perWeek) || perWeek < 1 || perWeek > 7) return { ok: false, error: '횟수는 주 1~7회로 골라 주세요' };
  const remindAt = o.remindAt ?? null;
  if (remindAt !== null && (typeof remindAt !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(remindAt))) return { ok: false, error: '알림 시각이 올바르지 않아요' };
  return { ok: true, title, perWeek, remindAt };
}

/** Monday of the week `d` is in, at local midnight. */
const weekStart = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));

type Row = { id: number; title: string; per_week: number; remind_at: string | null };

/** Weekly routines (홈트 twice a week, reading every day…) and the days they were done, in the panel's SQLite file. */
export class RoutineStore {
  private db: DatabaseSync;

  /** `path` is a file path or `:memory:`. A new database gets the starter routines. */
  constructor(path: string, private now: () => Date = () => new Date(), starters = STARTER_ROUTINES) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    const existed = this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'routines'").get();
    this.db.exec(`CREATE TABLE IF NOT EXISTS routines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      per_week INTEGER NOT NULL,
      remind_at TEXT
    );
    CREATE TABLE IF NOT EXISTS routine_checks (
      routine INTEGER NOT NULL REFERENCES routines(id),
      date TEXT NOT NULL,
      PRIMARY KEY (routine, date)
    );`);
    if (!existed) for (const r of starters) this.add(r);
  }

  /** Every routine with this week's progress, oldest first so rows stay where they are. */
  list(): RoutineList {
    const now = this.now();
    const today = dateKey(now);
    const monday = weekStart(now);
    const week = Array.from({ length: 7 }, (_, i) => dateKey(addDays(monday, i)));
    const checks = new Set(
      (this.db.prepare('SELECT routine, date FROM routine_checks WHERE date BETWEEN ? AND ?').all(week[0]!, week[6]!) as { routine: number; date: string }[]).map(
        (c) => `${c.routine} ${c.date}`,
      ),
    );
    const daysLeft = 7 - week.indexOf(today); // today included
    const rows = this.db.prepare('SELECT * FROM routines ORDER BY id').all() as Row[];
    const routines = rows.map((r): Routine => {
      const days = week.map((date) => ({ date, done: checks.has(`${r.id} ${date}`) }));
      const count = days.filter((d) => d.done).length;
      const missing = r.per_week - count;
      const state = checks.has(`${r.id} ${today}`) ? 'done' : missing <= 0 ? 'met' : missing >= daysLeft ? 'last' : 'due';
      return { id: r.id, title: r.title, perWeek: r.per_week, remindAt: r.remind_at, state, count, days };
    });
    return { today, routines };
  }

  /** False when there are already MAX_ROUTINES. */
  add(r: RoutineInput): boolean {
    const { n } = this.db.prepare('SELECT COUNT(*) AS n FROM routines').get() as { n: number };
    if (n >= MAX_ROUTINES) return false;
    this.db.prepare('INSERT INTO routines (title, per_week, remind_at) VALUES (?, ?, ?)').run(r.title, r.perWeek, r.remindAt);
    return true;
  }

  update(id: number, r: RoutineInput): boolean {
    return Number(this.db.prepare('UPDATE routines SET title = ?, per_week = ?, remind_at = ? WHERE id = ?').run(r.title, r.perWeek, r.remindAt, id).changes) > 0;
  }

  /** Deletes a routine and its checks. */
  remove(id: number): boolean {
    this.db.prepare('DELETE FROM routine_checks WHERE routine = ?').run(id);
    return Number(this.db.prepare('DELETE FROM routines WHERE id = ?').run(id).changes) > 0;
  }

  /** Marks a day (YYYY-MM-DD, one of the last CHECK_DAYS) done or not done. */
  check(id: number, date: string, done: boolean): 'ok' | 'bad_date' | 'not_found' {
    if (!this.db.prepare('SELECT 1 FROM routines WHERE id = ?').get(id)) return 'not_found';
    const now = this.now();
    if (!Array.from({ length: CHECK_DAYS }, (_, i) => dateKey(addDays(now, -i))).includes(date)) return 'bad_date';
    if (done) this.db.prepare('INSERT OR IGNORE INTO routine_checks (routine, date) VALUES (?, ?)').run(id, date);
    else this.db.prepare('DELETE FROM routine_checks WHERE routine = ? AND date = ?').run(id, date);
    return 'ok';
  }

  close() {
    this.db.close();
  }
}
