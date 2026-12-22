import type { EventStore } from './events.js';
import { addDays, AI_LOOKBACK_MS, AI_SESSION_MAX_MS, aiSpans, dateKey, overlap, startOfDay, tagTotals, type AiSession, type StudyStore, type TagTotal } from './study.js';

/** `tags`: the run's 순공 by activity tag (more than one when the tag was switched while running). */
export type HistoryRun = { start: string; end: string; ms: number; tags: TagTotal[] };
export type HistorySession = { id: string; agent: string; title: string; started: string; ended: string | null; summary: string | null };
/** A stretch of time inside one day. */
export type Span = { start: string; end: string };
export type HistoryDay = {
  date: string;
  /** When the day began on the server, so the iPad places `spans` right even in another time zone. */
  start: string;
  /** 순공 that day (runs clipped to the day). */
  ms: number;
  /** The same by activity tag, longest first, time without a tag last. */
  tags: TagTotal[];
  runs: HistoryRun[];
  ai: { ms: number; sessions: number; declared: HistorySession[] };
  /** When 순공 was really running (pauses left out) and when AI sessions were open, for the 10-minute day grid. */
  spans: { study: Span[]; ai: Span[] };
};
export type StudyHistory = {
  from: string;
  to: string;
  days: HistoryDay[];
  /** Days in a row with any 순공: `current` ends today (or yesterday when today has none yet). */
  streak: { current: number; longest: number };
  /** This week so far (Monday to today) by activity tag, whatever range was asked for. */
  week: { from: string; to: string; tags: TagTotal[] };
  /** The daily goal as set now (null when none); the calendar marks days that reached it. */
  goalMs: number | null;
};

/** Longest range one request may ask for. */
export const MAX_HISTORY_DAYS = 62;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const iso = (s: { start: number; end: number }): Span => ({ start: new Date(s.start).toISOString(), end: new Date(s.end).toISOString() });

/** Parses YYYY-MM-DD as a local date, or undefined. */
export function parseDate(s: string | undefined): Date | undefined {
  const m = s ? DATE.exec(s) : null;
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dateKey(d) === s ? d : undefined;
}

/**
 * 순공 and AI time per day from `from` to `to` (both inclusive, local days), for the history tab,
 * with the study streak worked out over all history.
 */
export function studyHistory(study: StudyStore, events: EventStore, from: Date, to: Date, now: Date): StudyHistory {
  const start = startOfDay(from);
  const end = addDays(startOfDay(to), 1);
  const segments = study.segments(start, end);
  const activity = events.since(new Date(start.getTime() - AI_LOOKBACK_MS).toISOString());
  const declared = study.sessionsSince(new Date(start.getTime() - AI_LOOKBACK_MS).toISOString());

  const days: HistoryDay[] = [];
  for (let day = start; day < end; day = addDays(day, 1)) {
    const next = addDays(day, 1);
    const a = day.getTime();
    const b = Math.min(next.getTime(), now.getTime());
    const studySpans: Span[] = [];
    const runs = new Map<number, { start: number; end: number; ms: number; parts: TagTotal[] }>();
    for (const s of segments) {
      const ms = overlap(s.start, s.end, a, b);
      if (ms <= 0) continue;
      const r = runs.get(s.run);
      const clipped = { start: Math.max(s.start, a), end: Math.min(s.end, b) };
      studySpans.push(iso(clipped));
      if (r) {
        r.end = Math.max(r.end, clipped.end);
        r.ms += ms;
        r.parts.push({ tag: s.tag, ms });
      } else runs.set(s.run, { ...clipped, ms, parts: [{ tag: s.tag, ms }] });
    }
    const dayRuns = [...runs.values()].sort((x, y) => x.start - y.start);
    // An open session counts until now, at most AI_SESSION_MAX_MS after it started (as in aiSpans).
    const effectiveEnd = (d: AiSession) =>
      d.ended === null ? Math.min(now.getTime(), Date.parse(d.started) + AI_SESSION_MAX_MS) : Date.parse(d.ended);
    const inDay = (d: AiSession) => Date.parse(d.started) < b && effectiveEnd(d) > a;
    const sessionsToday = a < now.getTime() ? declared.filter(inDay) : [];
    const ai = a < now.getTime() ? aiSpans(activity, day, new Date(b), undefined, sessionsToday) : { spans: [], sessions: 0 };
    days.push({
      date: dateKey(day),
      start: day.toISOString(),
      ms: dayRuns.reduce((sum, r) => sum + r.ms, 0),
      tags: tagTotals(dayRuns.flatMap((r) => r.parts)),
      runs: dayRuns.map((r) => ({ start: new Date(r.start).toISOString(), end: new Date(r.end).toISOString(), ms: r.ms, tags: tagTotals(r.parts) })),
      ai: {
        ms: ai.spans.reduce((sum, s) => sum + s.end - s.start, 0),
        sessions: ai.sessions,
        declared: sessionsToday.map(({ id, agent, title, started, ended, summary }) => ({ id, agent, title, started, ended, summary })),
      },
      spans: { study: studySpans, ai: ai.spans.map(iso) },
    });
  }
  return { from: dateKey(start), to: dateKey(addDays(end, -1)), days, streak: streak(study, now), week: weekTags(study, now), goalMs: study.goal() };
}

/** This week's 순공 by tag, from Monday (as in the AI work log's 이번 주) to now. */
function weekTags(study: StudyStore, now: Date): StudyHistory['week'] {
  const today = startOfDay(now);
  const from = addDays(today, -((today.getDay() + 6) % 7));
  const parts = study.segments(from, addDays(today, 1)).map((s) => ({ tag: s.tag, ms: overlap(s.start, s.end, from.getTime(), now.getTime()) }));
  return { from: dateKey(from), to: dateKey(today), tags: tagTotals(parts) };
}

/** Current and longest run of consecutive days with any 순공, over all history. */
export function streak(study: StudyStore, now: Date): { current: number; longest: number } {
  const studied = new Set<string>();
  for (const s of study.segments()) {
    // A segment can cross midnight: mark every day it touches.
    for (let d = startOfDay(new Date(s.start)); d.getTime() < s.end; d = addDays(d, 1)) {
      if (overlap(s.start, s.end, d.getTime(), addDays(d, 1).getTime()) > 0) studied.add(dateKey(d));
    }
  }
  const days = [...studied].sort();
  let longest = 0;
  let run = 0;
  let prev: Date | undefined;
  for (const key of days) {
    const d = parseDate(key)!;
    run = prev && dateKey(addDays(prev, 1)) === key ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  let current = 0;
  let d = startOfDay(now);
  if (!studied.has(dateKey(d))) d = addDays(d, -1);
  while (studied.has(dateKey(d))) {
    current++;
    d = addDays(d, -1);
  }
  return { current, longest };
}
