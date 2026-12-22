import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { CardBus } from './cards.js';
import type { EventStore } from './events.js';
import { duration, goalLabel, tagLine, weekday } from './format.js';
import { AI_SESSION_MAX_MS, BREAK_MAX_MINUTES, BREAK_MIN_MINUTES, GOAL_MAX_MINUTES, GOAL_MIN_MINUTES, startOfDay, tagTotals, type StudyStore, type StudySummary, type TagTotal } from './study.js';
import { studyHistory, type StudyHistory } from './studyHistory.js';
import { lastDays, parseRange, workLog } from './workLog.js';

export type StudyToolDeps = {
  events: EventStore;
  cards: CardBus;
  study: StudyStore;
  /** Today's summary, AI time included (the same numbers the iPad shows). */
  summary: () => StudySummary;
  /** Clock for work_log's default range. */
  now?: () => Date;
};

const MIN = 60_000;

/** 순공 minutes on one activity tag (`tag` null: no tag). */
export type TagMinutes = { tag: string | null; minutes: number };
const tagMinutes = (tags: TagTotal[]): TagMinutes[] => tags.filter((t) => t.ms >= MIN).map((t) => ({ tag: t.tag, minutes: Math.floor(t.ms / MIN) }));
const tagShape = z.array(z.object({ tag: z.string().nullable(), minutes: z.number() }));

const STATE = { idle: '쉬는 중', running: '순공 중', paused: '일시정지' } as const;

export type StudyReport = {
  state: StudySummary['state'];
  runMinutes: number;
  todayMinutes: number;
  weekMinutes: number;
  /** Yesterday's 순공 (the day before today in `week`). */
  yesterdayMinutes: number;
  /** Average of the 6 days before today, in minutes. */
  pastAverageMinutes: number;
  bestDay: { date: string; minutes: number } | null;
  studyDays: number;
  ai: { minutes: number; sessions: number };
  /** Daily goal, null when none is set. */
  goalMinutes: number | null;
  /** Days of the last 7 (today included) that reached the goal as set now; null without a goal. */
  goalDays: number | null;
  /** 순공 by activity tag, today and over the last 7 days. */
  todayTags: TagMinutes[];
  weekTags: TagMinutes[];
  lines: string[];
};

/** Daily report from a summary: today against the past six days, plus AI session time. */
export function studyReport(s: StudySummary): StudyReport {
  const minutes = (ms: number) => Math.floor(ms / MIN);
  const past = s.week.slice(0, -1);
  const pastAverage = past.length ? past.reduce((sum, d) => sum + d.ms, 0) / past.length : 0;
  const best = s.week.reduce<{ date: string; ms: number } | null>((b, d) => (d.ms > 0 && (!b || d.ms > b.ms) ? d : b), null);
  const weekMs = s.week.reduce((sum, d) => sum + d.ms, 0);
  const diff = s.todayMs - pastAverage;
  const yesterdayMs = s.week.length >= 2 ? s.week[s.week.length - 2].ms : 0;
  const vsYesterday = s.todayMs - yesterdayMs; // shown only when yesterday had 순공, like the timer card

  const lines = [
    `지금: ${STATE[s.state]}${s.state === 'idle' ? '' : ` (이번 회차 ${duration(s.runMs)})`}`,
    `오늘 순공 ${duration(s.todayMs)} · 지난 6일 평균 ${duration(pastAverage)} (${diff >= 0 ? '+' : '-'}${duration(Math.abs(diff))})${yesterdayMs >= MIN ? ` · 어제 ${duration(yesterdayMs)} (${vsYesterday >= 0 ? '+' : '-'}${duration(Math.abs(vsYesterday))})` : ''}`,
    `최근 7일 합계 ${duration(weekMs)} · 공부한 날 ${s.week.filter((d) => d.ms > 0).length}일${best ? ` · 가장 많이 한 날 ${best.date} ${duration(best.ms)}` : ''}`,
    `오늘 AI 세션 ${duration(s.ai.todayMs)} (${s.ai.sessions}회${s.ai.open ? `, 진행 중 ${s.ai.open}` : ''})`,
  ];
  const goalMs = s.goalMs;
  const goalDays = goalMs ? s.week.filter((d) => d.ms >= goalMs).length : null;
  if (goalMs) {
    const pct = Math.floor((s.todayMs / goalMs) * 100);
    const today = s.todayMs >= goalMs ? '달성' : `${pct}% (남은 ${duration(goalMs - s.todayMs)})`;
    lines.splice(2, 0, `오늘 목표 ${goalLabel(goalMs)} · ${today} · 최근 7일 중 ${goalDays}일 달성`);
  }
  const todayLine = tagLine(s.todayTags);
  const weekLine = tagLine(s.weekTags);
  if (todayLine) lines.push(`오늘 활동 ${todayLine}`);
  if (weekLine) lines.push(`최근 7일 활동 ${weekLine}`);
  return {
    state: s.state,
    runMinutes: minutes(s.runMs),
    todayMinutes: minutes(s.todayMs),
    weekMinutes: minutes(weekMs),
    yesterdayMinutes: minutes(yesterdayMs),
    pastAverageMinutes: minutes(pastAverage),
    bestDay: best ? { date: best.date, minutes: minutes(best.ms) } : null,
    studyDays: s.week.filter((d) => d.ms > 0).length,
    ai: { minutes: minutes(s.ai.todayMs), sessions: s.ai.sessions },
    goalMinutes: s.goalMs === null ? null : minutes(s.goalMs),
    goalDays,
    todayTags: tagMinutes(s.todayTags),
    weekTags: tagMinutes(s.weekTags),
    lines,
  };
}

export type HistoryReport = {
  from: string;
  to: string;
  studyMinutes: number;
  studyDays: number;
  /** Days that reached the daily goal as set now; null without a goal. */
  goalDays: number | null;
  goalMinutes: number | null;
  streak: { current: number; longest: number };
  days: { date: string; studyMinutes: number; runs: number; aiMinutes: number; goalMet: boolean; tags: TagMinutes[] }[];
  /** The whole range's 순공 by activity tag. */
  tags: TagMinutes[];
  lines: string[];
};

/** Per-day 순공 and AI time over a range, as Korean lines plus the numbers in minutes. */
export function historyReport(h: StudyHistory): HistoryReport {
  const minutes = (ms: number) => Math.floor(ms / MIN);
  const goalMs = h.goalMs;
  const met = (ms: number) => goalMs !== null && ms >= goalMs;
  const studyMs = h.days.reduce((sum, d) => sum + d.ms, 0);
  const studyDays = h.days.filter((d) => d.ms > 0).length;
  const goalDays = goalMs === null ? null : h.days.filter((d) => met(d.ms)).length;
  const lines = [
    `${h.from} ~ ${h.to} 순공 ${duration(studyMs)} · 공부한 날 ${studyDays}일${studyDays ? ` · 하루 평균 ${duration(studyMs / studyDays)}` : ''}`,
    ...(goalMs === null ? [] : [`목표 ${goalLabel(goalMs)} 달성 ${goalDays}일`]),
    `연속 ${h.streak.current}일 · 최장 ${h.streak.longest}일`,
  ];
  const tags = tagTotals(h.days.flatMap((d) => d.tags));
  const tagsLine = tagLine(tags);
  if (tagsLine) lines.push(`활동 ${tagsLine}`);
  for (const d of h.days) {
    if (d.ms === 0 && d.ai.ms === 0) continue;
    const ai = d.ai.ms > 0 ? ` · AI ${duration(d.ai.ms)}` : '';
    lines.push(`${d.date.slice(5)} (${weekday(d.date)}) 순공 ${duration(d.ms)}${d.runs.length ? ` (${d.runs.length}회)` : ''}${ai}${met(d.ms) ? ' ✓' : ''}`);
    const dayTags = tagLine(d.tags);
    if (dayTags) lines.push(`  ${dayTags}`);
  }
  return {
    from: h.from,
    to: h.to,
    studyMinutes: minutes(studyMs),
    studyDays,
    goalDays,
    goalMinutes: goalMs === null ? null : minutes(goalMs),
    streak: h.streak,
    days: h.days.map((d) => ({ date: d.date, studyMinutes: minutes(d.ms), runs: d.runs.length, aiMinutes: minutes(d.ai.ms), goalMet: met(d.ms), tags: tagMinutes(d.tags) })),
    tags: tagMinutes(tags),
    lines,
  };
}

const rangeError = (error: 'bad_range' | 'range_too_long') =>
  error === 'range_too_long' ? '기간은 62일까지예요.' : 'from과 to는 YYYY-MM-DD이고 from이 to보다 늦으면 안 돼요.';

const agentName = z.string().min(1).max(60).default('agent').describe('Who is asking, shown on the iPad');

const statusShape = {
  state: z.enum(['idle', 'running', 'paused']),
  runMinutes: z.number(),
  todayMinutes: z.number(),
  aiMinutes: z.number(),
  aiSessions: z.number(),
  goalMinutes: z.number().nullable(),
  /** Break nudge interval, null when off. */
  breakMinutes: z.number().nullable(),
  /** Activity tag picked now, and the ones to pick from. */
  tag: z.string().nullable(),
  tags: z.array(z.string()),
};
const status = (s: StudySummary) => ({
  state: s.state,
  runMinutes: Math.floor(s.runMs / MIN),
  todayMinutes: Math.floor(s.todayMs / MIN),
  aiMinutes: Math.floor(s.ai.todayMs / MIN),
  aiSessions: s.ai.sessions,
  goalMinutes: s.goalMs === null ? null : Math.floor(s.goalMs / MIN),
  breakMinutes: s.breakMs === null ? null : Math.floor(s.breakMs / MIN),
  tag: s.tag,
  tags: s.tags,
});
const statusText = (s: StudySummary) =>
  `${STATE[s.state]}${s.tag ? ` · 활동 ${s.tag}` : ''} · 이번 회차 ${duration(s.runMs)} · 오늘 순공 ${duration(s.todayMs)} · 오늘 AI 세션 ${duration(s.ai.todayMs)} (${s.ai.sessions}회)${s.goalMs ? ` · 오늘 목표 ${goalLabel(s.goalMs)}` : ''}`;

/**
 * 순공 timer tools on the panel MCP server, so an agent (Claude Code) can read and drive the timer.
 * Changes made by an agent show a card on the iPad and are logged as activity, so the person always sees them.
 */
export function registerStudyTools(server: McpServer, deps: StudyToolDeps) {
  const { events, cards, study, summary } = deps;
  const now = deps.now ?? (() => new Date());

  server.registerTool(
    'study_status',
    {
      title: 'Read the 순공 timer',
      description: "The study timer's state, the current run and today's totals (study time and AI session time), in minutes.",
      inputSchema: {},
      outputSchema: statusShape,
      annotations: { readOnlyHint: true },
    },
    async () => {
      const s = summary();
      return { content: [{ type: 'text', text: statusText(s) }], structuredContent: status(s) };
    },
  );

  const change = (
    name: 'study_start' | 'study_pause' | 'study_stop',
    title: string,
    description: string,
    run: () => void,
    card: (agent: string, s: StudySummary) => { title: string; lines: string[] },
  ) =>
    server.registerTool(
      name,
      { title, description, inputSchema: { agent: agentName }, outputSchema: statusShape },
      async ({ agent }) => {
        run();
        const s = summary();
        const shown = card(agent, s);
        cards.show({ agent, level: 'info', ...shown });
        events.add({ agent, tool: name, input: shown.title, status: 'ok', result: statusText(s) });
        return { content: [{ type: 'text', text: statusText(s) }], structuredContent: status(s) };
      },
    );

  change(
    'study_start',
    'Start the 순공 timer',
    'Starts a study run, or resumes a paused one. Does nothing while it is already running. Shows a card on the iPad.',
    () => study.start(),
    (agent, s) => ({ title: `${agent}: 순공 타이머 시작`, lines: [`오늘 순공 ${duration(s.todayMs)}`] }),
  );
  change(
    'study_pause',
    'Pause the 순공 timer',
    'Pauses the current run (paused time does not count). Shows a card on the iPad.',
    () => study.pause(),
    (agent, s) => ({ title: `${agent}: 순공 일시정지`, lines: [`이번 회차 ${duration(s.runMs)}`] }),
  );
  change(
    'study_stop',
    'Stop the 순공 timer',
    'Ends the current run. Shows a card on the iPad with the run and today totals.',
    () => {
      study.stop();
    },
    (agent, s) => ({ title: `${agent}: 순공 정지`, lines: [`오늘 순공 ${duration(s.todayMs)}`] }),
  );

  server.registerTool(
    'study_tag',
    {
      title: 'Pick the 순공 activity tag',
      description:
        'Picks what the 순공 timer counts toward (for example 개발 or 글쓰기), or no tag with tag: null. While the timer runs, time from now on counts toward it; ' +
        'otherwise the next study_start uses it. Only tags on the owner\'s list (`tags` in study_status) work. Shows a card on the iPad.',
      inputSchema: { tag: z.string().max(60).nullable().describe('A tag from the list, or null for none'), agent: agentName },
      outputSchema: statusShape,
    },
    async ({ tag, agent }) => {
      if (!study.setTag(tag)) {
        return { content: [{ type: 'text', text: `No tag "${tag}". Tags: ${study.tags().join(', ') || '(none)'}.` }], isError: true };
      }
      const s = summary();
      const title = tag === null ? `${agent}: 활동 태그 없음` : `${agent}: 활동 ${tag}`;
      cards.show({ agent, level: 'info', title, lines: [`오늘 순공 ${duration(s.todayMs)}`] });
      events.add({ agent, tool: 'study_tag', input: title, status: 'ok', result: statusText(s) });
      return { content: [{ type: 'text', text: statusText(s) }], structuredContent: status(s) };
    },
  );

  server.registerTool(
    'study_goal',
    {
      title: 'Set the daily 순공 goal',
      description:
        'Sets the daily study goal in minutes (10 to 960), or clears it with minutes: null. The timer card, the dashboard and the 기록 calendar use it. Shows a card on the iPad.',
      inputSchema: {
        minutes: z.number().int().min(GOAL_MIN_MINUTES).max(GOAL_MAX_MINUTES).nullable().describe('Daily goal in minutes, or null to clear it'),
        agent: agentName,
      },
      outputSchema: statusShape,
    },
    async ({ minutes, agent }) => {
      study.setGoal(minutes);
      const s = summary();
      const title = minutes === null ? `${agent}: 하루 목표 지움` : `${agent}: 하루 목표 ${goalLabel(minutes * MIN)}`;
      const lines = [`오늘 순공 ${duration(s.todayMs)}${s.goalMs ? ` · ${Math.min(100, Math.floor((s.todayMs / s.goalMs) * 100))}%` : ''}`];
      cards.show({ agent, level: 'info', title, lines });
      events.add({ agent, tool: 'study_goal', input: title, status: 'ok', result: statusText(s) });
      return { content: [{ type: 'text', text: statusText(s) }], structuredContent: status(s) };
    },
  );

  server.registerTool(
    'study_break',
    {
      title: 'Set the break reminder interval',
      description: `Sets after how many minutes of 순공 without a pause the timer card suggests a break (${BREAK_MIN_MINUTES} to ${BREAK_MAX_MINUTES}), or turns it off with minutes: 0. Shows a card on the iPad.`,
      inputSchema: {
        minutes: z
          .number()
          .int()
          .refine((m) => m === 0 || (m >= BREAK_MIN_MINUTES && m <= BREAK_MAX_MINUTES), `0, or ${BREAK_MIN_MINUTES} to ${BREAK_MAX_MINUTES}`)
          .describe('Minutes of study before a break reminder, or 0 to turn it off'),
        agent: agentName,
      },
      outputSchema: statusShape,
    },
    async ({ minutes, agent }) => {
      study.setBreakAfter(minutes);
      const s = summary();
      const title = minutes === 0 ? `${agent}: 쉬는 시간 알림 끔` : `${agent}: ${goalLabel(minutes * MIN)}마다 쉬는 시간 알림`;
      cards.show({ agent, level: 'info', title, lines: [`이번 회차 ${duration(s.runMs)}`] });
      events.add({ agent, tool: 'study_break', input: title, status: 'ok', result: statusText(s) });
      return { content: [{ type: 'text', text: statusText(s) }], structuredContent: status(s) };
    },
  );

  server.registerTool(
    'session_start',
    {
      title: 'Start an AI session',
      description:
        'Marks the start of an AI work session, counted in today\'s AI session time on the iPad until session_end. ' +
        "Pass your own session id (for Claude Code, its session id) so this session and your logged activity count once. " +
        'Calling it again with the id of an open session returns that session; after session_end the same id starts a new block.',
      inputSchema: {
        title: z.string().min(1).max(200).describe('What the session is about, in one line'),
        session: z.string().min(1).max(120).optional().describe('Your session id; one is made up when left out'),
        agent: agentName,
      },
      outputSchema: { id: z.string(), started: z.string() },
    },
    async ({ title, session, agent }) => {
      const s = study.startSession({ agent, title, ...(session ? { id: session } : {}) });
      events.add({ agent, tool: 'session_start', input: title, status: 'ok', session: s.id, result: 'AI 세션 시작' });
      return { content: [{ type: 'text', text: `AI session ${s.id} started.` }], structuredContent: { id: s.id, started: s.started } };
    },
  );

  server.registerTool(
    'session_end',
    {
      title: 'End an AI session',
      description: 'Ends a session started with session_start and shows a card on the iPad with its length and your summary.',
      inputSchema: {
        session: z.string().min(1).max(120).describe('The id session_start returned (or the one you passed)'),
        summary: z.string().max(500).optional().describe('What got done, in a line or two'),
        agent: agentName,
      },
      outputSchema: { id: z.string(), minutes: z.number() },
    },
    async ({ session, summary: done, agent }) => {
      const s = study.endSession(session, done);
      if (!s) {
        // Name the sessions that are open, so the agent can retry with the right id (session_list has more).
        const open = study.sessionsSince(now().toISOString()).filter((o) => o.ended === null);
        const hint = open.length ? ` Open sessions: ${open.map((o) => `"${o.id}" (${o.title})`).join(', ')}.` : ' No session is open.';
        return { content: [{ type: 'text', text: `No open AI session "${session}".${hint}` }], isError: true };
      }
      const minutes = Math.floor((Date.parse(s.ended!) - Date.parse(s.started)) / MIN);
      cards.show({ agent, level: 'ok', title: `${agent}: AI 세션 끝 (${duration(minutes * MIN)})`, lines: [s.title, ...(done ? [done] : [])] });
      events.add({ agent, tool: 'session_end', input: s.title, status: 'ok', session: s.id, result: done ?? `AI 세션 ${duration(minutes * MIN)}` });
      return { content: [{ type: 'text', text: `AI session ${s.id} ended after ${minutes} min.` }], structuredContent: { id: s.id, minutes } };
    },
  );

  const listed = z.object({
    id: z.string(),
    agent: z.string(),
    title: z.string(),
    started: z.string(),
    ended: z.string().nullable(),
    minutes: z.number(),
    summary: z.string().nullable(),
    stale: z.boolean(),
  });
  server.registerTool(
    'session_list',
    {
      title: 'List AI sessions',
      description:
        'The AI sessions declared with session_start that are still open, and the ones that ended today, newest first. ' +
        'Use it to find the id of a session to end. An open session older than 12 hours no longer counts toward AI time and is marked stale; end it with session_end.',
      inputSchema: {},
      outputSchema: { open: z.array(listed), endedToday: z.array(listed) },
      annotations: { readOnlyHint: true },
    },
    async () => {
      const t = now();
      const all = study.sessionsSince(startOfDay(t).toISOString()).reverse();
      const view = (s: (typeof all)[number]) => {
        const end = s.ended === null ? t.getTime() : Date.parse(s.ended);
        const stale = s.ended === null && t.getTime() - Date.parse(s.started) > AI_SESSION_MAX_MS;
        return { id: s.id, agent: s.agent, title: s.title, started: s.started, ended: s.ended, minutes: Math.floor((end - Date.parse(s.started)) / MIN), summary: s.summary, stale };
      };
      const open = all.filter((s) => s.ended === null).map(view);
      const endedToday = all.filter((s) => s.ended !== null).map(view);
      const line = (s: ReturnType<typeof view>) =>
        `- ${s.title} · ${s.agent} · ${s.id} · ${s.ended === null ? '진행 중' : '끝'} ${duration(s.minutes * MIN)}${s.stale ? ' (12시간 넘음, 끝내 주세요)' : ''}`;
      const lines = [
        open.length ? `진행 중인 AI 세션 ${open.length}개` : '진행 중인 AI 세션이 없어요.',
        ...open.map(line),
        ...(endedToday.length ? [`오늘 끝난 AI 세션 ${endedToday.length}개`, ...endedToday.map(line)] : []),
      ];
      return { content: [{ type: 'text', text: lines.join('\n') }], structuredContent: { open, endedToday } };
    },
  );

  server.registerTool(
    'study_report',
    {
      title: 'Daily study report',
      description:
        "Today's 순공 against the past six days (average, best day, days studied) and today's AI session time. " +
        'Returns Korean lines ready to show, plus the numbers in minutes.',
      inputSchema: { show_on_ipad: z.boolean().default(false).describe('Also show the report as a card on the iPad'), agent: agentName },
      outputSchema: {
        state: z.enum(['idle', 'running', 'paused']),
        runMinutes: z.number(),
        todayMinutes: z.number(),
        weekMinutes: z.number(),
        yesterdayMinutes: z.number(),
        pastAverageMinutes: z.number(),
        bestDay: z.object({ date: z.string(), minutes: z.number() }).nullable(),
        studyDays: z.number(),
        ai: z.object({ minutes: z.number(), sessions: z.number() }),
        goalMinutes: z.number().nullable(),
        goalDays: z.number().nullable(),
        todayTags: tagShape,
        weekTags: tagShape,
        lines: z.array(z.string()),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ show_on_ipad, agent }) => {
      const report = studyReport(summary());
      if (show_on_ipad) cards.show({ agent, level: 'info', title: '오늘의 순공 리포트', lines: report.lines });
      return { content: [{ type: 'text', text: report.lines.join('\n') }], structuredContent: report };
    },
  );

  const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  server.registerTool(
    'study_history',
    {
      title: '순공 history by day',
      description:
        '순공 per day (time and number of runs), AI session time, days that reached the daily goal and the study streak, over a range. ' +
        'Defaults to the last 7 days; at most 62. Returns Korean lines (days without study or AI time left out) plus the numbers in minutes.',
      inputSchema: {
        from: day.optional().describe('First day, YYYY-MM-DD (server local time)'),
        to: day.optional().describe('Last day, YYYY-MM-DD, inclusive'),
      },
      outputSchema: {
        from: z.string(),
        to: z.string(),
        studyMinutes: z.number(),
        studyDays: z.number(),
        goalDays: z.number().nullable(),
        goalMinutes: z.number().nullable(),
        streak: z.object({ current: z.number(), longest: z.number() }),
        days: z.array(z.object({ date: z.string(), studyMinutes: z.number(), runs: z.number(), aiMinutes: z.number(), goalMet: z.boolean(), tags: tagShape })),
        tags: tagShape,
        lines: z.array(z.string()),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ from, to }) => {
      const t = now();
      const range = from || to ? parseRange(from ?? to, to ?? from) : lastDays(t, 7);
      if ('error' in range) return { content: [{ type: 'text', text: rangeError(range.error) }], isError: true };
      const report = historyReport(studyHistory(study, events, range.from, range.to, t));
      return { content: [{ type: 'text', text: report.lines.join('\n') }], structuredContent: report };
    },
  );

  server.registerTool(
    'work_log',
    {
      title: 'AI work log as Markdown',
      description:
        'AI session time and the sessions you declared with session_start / session_end (title, time, length, summary), per day, as Markdown for a portfolio or a retro. Defaults to the last 7 days; at most 62 days.',
      inputSchema: {
        from: day.optional().describe('First day, YYYY-MM-DD (server local time)'),
        to: day.optional().describe('Last day, YYYY-MM-DD, inclusive'),
      },
      outputSchema: {
        from: z.string(),
        to: z.string(),
        aiMinutes: z.number(),
        sessions: z.number(),
        declared: z.number(),
        studyMinutes: z.number(),
        aiDays: z.number(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ from, to }) => {
      const t = now();
      const range = from || to ? parseRange(from ?? to, to ?? from) : lastDays(t, 7);
      if ('error' in range) return { content: [{ type: 'text', text: rangeError(range.error) }], isError: true };
      const log = workLog(study, events, range.from, range.to, t);
      return {
        content: [{ type: 'text', text: log.markdown }],
        structuredContent: {
          from: log.from,
          to: log.to,
          aiMinutes: Math.floor(log.aiMs / MIN),
          sessions: log.sessions,
          declared: log.declared,
          studyMinutes: Math.floor(log.studyMs / MIN),
          aiDays: log.aiDays,
        },
      };
    },
  );
}
