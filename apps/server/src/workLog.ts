import type { EventStore } from './events.js';
import { addDays, AI_LOOKBACK_MS, AI_SESSION_MAX_MS, aiTime, dateKey, startOfDay, type AiSession, type StudyStore } from './study.js';
import { MAX_HISTORY_DAYS, parseDate, studyHistory, type HistoryDay } from './studyHistory.js';

const MIN = 60_000;
const two = (n: number) => String(n).padStart(2, '0');
const hm = (iso: string) => {
  const d = new Date(iso);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** "2시간 5분" / "12분" / "0분". */
function duration(ms: number) {
  const m = Math.floor(ms / MIN);
  const h = Math.floor(m / 60);
  return h ? `${h}시간 ${m % 60}분` : `${m}분`;
}

/** Keeps agent-written text on one Markdown line and stops it from opening headings, lists or links. */
function oneLine(s: string) {
  return s.replace(/\s+/g, ' ').trim().replace(/([\\`*_[\]<>#|])/g, '\\$1');
}

export type WorkLog = {
  from: string;
  to: string;
  /** AI session time and count over the range, from activity and declared sessions (as on the 기록 tab). */
  aiMs: number;
  sessions: number;
  /** Sessions agents declared with session_start / session_end, oldest first. */
  declared: number;
  studyMs: number;
  /** Days with any AI session time. */
  aiDays: number;
  markdown: string;
};

/**
 * AI work log for a date range, as Markdown to paste into a portfolio or a retro: totals, then each day with AI
 * time, listing the sessions agents declared (title, time, length, summary). Days without AI time are left out.
 */
export function workLog(study: StudyStore, events: EventStore, from: Date, to: Date, now: Date): WorkLog {
  const { days } = studyHistory(study, events, from, to, now);
  const aiDays = days.filter((d) => d.ai.ms > 0 || d.ai.declared.length > 0);
  const aiMs = days.reduce((sum, d) => sum + d.ai.ms, 0);
  // Count sessions over the whole range at once: a session across midnight shows on both days but is one session.
  const start = startOfDay(from);
  const end = addDays(startOfDay(to), 1);
  const since = new Date(start.getTime() - AI_LOOKBACK_MS).toISOString();
  const open = (d: AiSession) => (d.ended === null ? Math.min(now.getTime(), Date.parse(d.started) + AI_SESSION_MAX_MS) : Date.parse(d.ended));
  const inRange = study.sessionsSince(since).filter((d) => Date.parse(d.started) < end.getTime() && open(d) > start.getTime());
  const sessions = start < now ? aiTime(events.since(since), start, now, undefined, inRange, end).sessions : 0;
  const studyMs = days.reduce((sum, d) => sum + d.ms, 0);
  // A declared session that crosses midnight shows on both days; count it once.
  const declared = new Set(days.flatMap((d) => d.ai.declared.map((s) => `${s.id}@${s.started}`))).size;
  const range = `${dateKey(startOfDay(from))} ~ ${dateKey(startOfDay(to))}`;

  const lines = [`# AI 작업 기록 (${range})`, ''];
  lines.push(`- AI 세션 ${duration(aiMs)} · ${sessions}회 · ${aiDays.filter((d) => d.ai.ms > 0).length}일`);
  lines.push(`- 제목을 남긴 세션 ${declared}개`);
  lines.push(`- 같은 기간 순공 ${duration(studyMs)}`);
  if (aiDays.length === 0) lines.push('', '이 기간에는 AI 세션 기록이 없어요.');
  for (const d of aiDays) lines.push('', ...dayLines(d));
  return { from: dateKey(startOfDay(from)), to: dateKey(startOfDay(to)), aiMs, sessions, declared, studyMs, aiDays: aiDays.length, markdown: `${lines.join('\n')}\n` };
}

function dayLines(d: HistoryDay): string[] {
  const [y, m, day] = d.date.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(y, m - 1, day).getDay()];
  const out = [`## ${d.date} (${weekday}) · AI ${duration(d.ai.ms)} · ${d.ai.sessions}회`];
  if (d.ai.declared.length === 0) out.push('', '- 제목 없이 기록된 작업만 있어요.');
  else out.push('');
  for (const s of d.ai.declared) {
    const end = s.ended ? hm(s.ended) : '진행 중';
    const len = s.ended ? ` (${duration(Date.parse(s.ended) - Date.parse(s.started))})` : '';
    out.push(`- **${oneLine(s.title)}** · ${oneLine(s.agent)} · ${hm(s.started)}–${end}${len}`);
    if (s.summary) out.push(`  - ${oneLine(s.summary)}`);
  }
  return out;
}

/** Parses ?from=&to= (YYYY-MM-DD, inclusive, at most MAX_HISTORY_DAYS), or says what is wrong. */
export function parseRange(fromText: string | undefined, toText: string | undefined): { from: Date; to: Date } | { error: 'bad_range' | 'range_too_long' } {
  const from = parseDate(fromText);
  const to = parseDate(toText);
  if (!from || !to || to < from) return { error: 'bad_range' };
  if (Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1 > MAX_HISTORY_DAYS) return { error: 'range_too_long' };
  return { from, to };
}

/** The last `days` days up to today, for a default range. */
export function lastDays(now: Date, days: number): { from: Date; to: Date } {
  const to = startOfDay(now);
  return { from: addDays(to, -(days - 1)), to };
}
