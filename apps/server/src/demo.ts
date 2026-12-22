import type { EventStore, NewEvent } from './events.js';
import type { RoutineStore } from './routines.js';
import type { StudyStore } from './study.js';

const MIN = 60_000;

/** Minutes studied on each of the 6 days before today, oldest first (one evening run per day). */
const PAST_WEEK = [95, 140, 0, 180, 75, 120];
/** The activity tag of each of those runs. */
const PAST_TAGS = ['개발', '이력서 작성', null, '개발', '책읽기', '글쓰기'];

/** A short made-up Claude Code session: what the person asked, the steps, and the reply. */
const SESSION: (NewEvent & { at: number })[] = [
  { at: 0, kind: 'prompt', agent: 'claude-code', tool: 'prompt', input: '대시보드에 이번 주 순공 그래프를 추가해 줘', status: 'ok' },
  { at: 1, agent: 'claude-code', tool: 'Read', input: 'apps/web/src/DashboardTab.tsx 읽기', status: 'ok', durationMs: 120 },
  { at: 3, agent: 'claude-code', tool: 'Edit', input: 'apps/web/src/DashboardTab.tsx 수정', status: 'ok', durationMs: 340 },
  { at: 6, agent: 'claude-code', tool: 'Bash', input: '테스트 실행', detail: 'npm test', status: 'ok', durationMs: 8200 },
  { at: 9, agent: 'claude-code', tool: 'Bash', input: '빌드', detail: 'npm run build', status: 'ok', durationMs: 5400 },
  { at: 12, kind: 'reply', agent: 'claude-code', tool: 'reply', input: '그래프를 추가했어요. 테스트와 빌드 모두 통과했어요.', status: 'ok' },
];

/** AI sessions an agent declared on past days (days ago, start hour, minutes, title, summary), for the 기록 tab. */
const DECLARED: [number, number, number, string, string][] = [
  [2, 14, 70, '포트폴리오 README 정리', '설치 방법, 스크린샷, 구조 그림을 추가했어요.'],
  [1, 21, 45, '공부 기록 탭 설계', '달력, 연속 기록, 날짜별 회차를 정했어요.'],
];

/**
 * Fills a fresh database with a believable day for `npm run demo`: a week of 순공 runs,
 * one study run earlier today, two finished AI sessions today, and two declared AI sessions on past days
 * (titles and summaries for the 기록 tab). All data is made up.
 */
export function seedDemo(events: EventStore, study: StudyStore, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  PAST_WEEK.forEach((minutes, i) => {
    if (!minutes) return;
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + i, 20, 0);
    study.record(start, new Date(start.getTime() + minutes * MIN), PAST_TAGS[i]);
  });

  // A 2-hour daily goal, so the timer card and the 기록 calendar show it.
  study.setGoal(120);

  // Today: a 50-minute run that ended an hour ago, if that is still today.
  const runEnd = new Date(now.getTime() - 60 * MIN);
  const runStart = new Date(runEnd.getTime() - 50 * MIN);
  if (runStart >= today) study.record(runStart, runEnd, '이력서 작성');
  study.setTag('개발');

  for (const [ago, hour, minutes, title, summary] of DECLARED) {
    const started = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ago, hour, 0);
    const ended = new Date(started.getTime() + minutes * MIN);
    study.recordSession({ id: `demo-past-${ago}`, agent: 'claude-code', title, started, ended, summary });
  }

  // Two AI sessions today, 2.5 hours and 40 minutes ago (kept inside today when it is early).
  for (const [id, agoMin] of [['demo-1', 150], ['demo-2', 40]] as const) {
    const base = Math.max(today.getTime(), now.getTime() - agoMin * MIN);
    for (const { at, ...e } of SESSION) {
      const time = new Date(Math.min(base + at * MIN, now.getTime())).toISOString();
      events.add({ ...e, session: id, time });
    }
  }
}

/** Ticks some of this week's past days for the starter routines, so the demo shows progress. Today stays open. */
export function seedDemoRoutines(routines: RoutineStore) {
  const { today, routines: list } = routines.list();
  list.forEach((r, i) => {
    const past = r.days.filter((d) => d.date < today);
    // The first routine (twice a week) once, the others on every past day but one.
    const done = i === 0 ? past.slice(0, 1) : past.filter((_, day) => day !== i);
    for (const d of done) routines.check(r.id, d.date, true);
  });
}
