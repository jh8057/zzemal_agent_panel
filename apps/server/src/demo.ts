import type { EventStore, NewEvent } from './events.js';
import type { StudyStore } from './study.js';

const MIN = 60_000;

/** Minutes studied on each of the 6 days before today, oldest first (one evening run per day). */
const PAST_WEEK = [95, 140, 0, 180, 75, 120];

/** A short made-up Claude Code session: what the person asked, the steps, and the reply. */
const SESSION: (NewEvent & { at: number })[] = [
  { at: 0, kind: 'prompt', agent: 'claude-code', tool: 'prompt', input: '대시보드에 이번 주 순공 그래프를 추가해 줘', status: 'ok' },
  { at: 1, agent: 'claude-code', tool: 'Read', input: 'apps/web/src/DashboardTab.tsx 읽기', status: 'ok', durationMs: 120 },
  { at: 3, agent: 'claude-code', tool: 'Edit', input: 'apps/web/src/DashboardTab.tsx 수정', status: 'ok', durationMs: 340 },
  { at: 6, agent: 'claude-code', tool: 'Bash', input: '테스트 실행', detail: 'npm test', status: 'ok', durationMs: 8200 },
  { at: 9, agent: 'claude-code', tool: 'Bash', input: '빌드', detail: 'npm run build', status: 'ok', durationMs: 5400 },
  { at: 12, kind: 'reply', agent: 'claude-code', tool: 'reply', input: '그래프를 추가했어요. 테스트와 빌드 모두 통과했어요.', status: 'ok' },
];

/**
 * Fills a fresh database with a believable day for `npm run demo`: a week of 순공 runs,
 * one study run earlier today, and two finished AI sessions today. All data is made up.
 */
export function seedDemo(events: EventStore, study: StudyStore, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  PAST_WEEK.forEach((minutes, i) => {
    if (!minutes) return;
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + i, 20, 0);
    study.record(start, new Date(start.getTime() + minutes * MIN));
  });

  // Today: a 50-minute run that ended an hour ago, if that is still today.
  const runEnd = new Date(now.getTime() - 60 * MIN);
  const runStart = new Date(runEnd.getTime() - 50 * MIN);
  if (runStart >= today) study.record(runStart, runEnd);

  // Two AI sessions today, 2.5 hours and 40 minutes ago (kept inside today when it is early).
  for (const [id, agoMin] of [['demo-1', 150], ['demo-2', 40]] as const) {
    const base = Math.max(today.getTime(), now.getTime() - agoMin * MIN);
    for (const { at, ...e } of SESSION) {
      const time = new Date(Math.min(base + at * MIN, now.getTime())).toISOString();
      events.add({ ...e, session: id, time });
    }
  }
}
