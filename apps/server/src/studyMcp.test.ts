import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { CardBus } from './cards.js';
import { EventStore } from './events.js';
import { StudyStore, type StudySummary } from './study.js';
import { studyReport } from './studyMcp.js';

const MIN = 60_000;
const at = (h: number, m = 0, day = 17) => new Date(2026, 11, day, h, m);
function clock(start: Date) {
  let t = start.getTime();
  return { now: () => new Date(t), set: (d: Date) => void (t = d.getTime()) };
}

async function agentFor(app: ReturnType<typeof createApp>) {
  const transport = new StreamableHTTPClientTransport(new URL('http://panel.test/mcp'), {
    fetch: (url, init) => Promise.resolve(app.fetch(new Request(url, init))),
  });
  const client = new Client({ name: 'test-agent', version: '0' });
  await client.connect(transport);
  return client;
}

describe('study tools on the panel MCP server', () => {
  const clients: Client[] = [];
  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
  });

  it('lets an agent start, read, pause and stop the timer, and tells the iPad', async () => {
    const c = clock(at(9));
    const events = new EventStore(':memory:', c.now);
    const study = new StudyStore(':memory:', c.now);
    const cards = new CardBus(c.now);
    const shown: string[] = [];
    cards.subscribe((card) => shown.push(card.title));
    const app = createApp({ now: c.now, events, study, cards, sweepMs: 0 });
    const agent = await agentFor(app);
    clients.push(agent);

    const start = await agent.callTool({ name: 'study_start', arguments: { agent: 'claude' } });
    expect(start.structuredContent).toMatchObject({ state: 'running', runMinutes: 0 });
    c.set(at(9, 40));
    const status = await agent.callTool({ name: 'study_status', arguments: {} });
    expect(status.structuredContent).toMatchObject({ state: 'running', runMinutes: 40, todayMinutes: 40 });
    expect((status.content as { text: string }[])[0].text).toContain('오늘 순공 40분');

    await agent.callTool({ name: 'study_pause', arguments: { agent: 'claude' } });
    c.set(at(10));
    const stop = await agent.callTool({ name: 'study_stop', arguments: { agent: 'claude' } });
    expect(stop.structuredContent).toMatchObject({ state: 'idle', todayMinutes: 40 });

    // The iPad sees the same numbers, a card for each change, and the changes in activity.
    expect((await (await app.request('/api/study')).json()).todayMs).toBe(40 * MIN);
    expect(shown).toEqual(['claude: 순공 타이머 시작', 'claude: 순공 일시정지', 'claude: 순공 정지']);
    expect(events.list().map((e) => e.tool)).toEqual(['study_stop', 'study_pause', 'study_start']);
  });

  it('lets an agent set and clear the daily goal, with a card and an activity row', async () => {
    const c = clock(at(9));
    const events = new EventStore(':memory:', c.now);
    const study = new StudyStore(':memory:', c.now);
    study.record(at(8), at(8, 30));
    const cards = new CardBus(c.now);
    const shown: { title: string; lines: string[] }[] = [];
    cards.subscribe((card) => shown.push({ title: card.title, lines: card.lines }));
    const app = createApp({ now: c.now, events, study, cards, sweepMs: 0 });
    const agent = await agentFor(app);
    clients.push(agent);

    const set = await agent.callTool({ name: 'study_goal', arguments: { minutes: 120, agent: 'claude' } });
    expect(set.structuredContent).toMatchObject({ goalMinutes: 120, todayMinutes: 30 });
    expect((await (await app.request('/api/study')).json()).goalMs).toBe(120 * MIN);
    expect(shown[0]).toEqual({ title: 'claude: 하루 목표 2시간', lines: ['오늘 순공 30분 · 25%'] });
    expect(events.list()[0]).toMatchObject({ tool: 'study_goal', agent: 'claude' });

    // Out of range is refused by the schema and changes nothing.
    const bad = await agent.callTool({ name: 'study_goal', arguments: { minutes: 5 } });
    expect(bad.isError).toBe(true);
    expect(study.goal()).toBe(120 * MIN);

    const cleared = await agent.callTool({ name: 'study_goal', arguments: { minutes: null, agent: 'claude' } });
    expect(cleared.structuredContent).toMatchObject({ goalMinutes: null });
    expect(shown[1].title).toBe('claude: 하루 목표 지움');
  });

  it('lets an agent set and turn off the break reminder, with a card and an activity row', async () => {
    const c = clock(at(9));
    const events = new EventStore(':memory:', c.now);
    const study = new StudyStore(':memory:', c.now);
    const cards = new CardBus(c.now);
    const shown: string[] = [];
    cards.subscribe((card) => shown.push(card.title));
    const app = createApp({ now: c.now, events, study, cards, sweepMs: 0 });
    const agent = await agentFor(app);
    clients.push(agent);

    expect((await agent.callTool({ name: 'study_status', arguments: {} })).structuredContent).toMatchObject({ breakMinutes: 50 });
    const set = await agent.callTool({ name: 'study_break', arguments: { minutes: 25, agent: 'claude' } });
    expect(set.structuredContent).toMatchObject({ breakMinutes: 25 });
    expect((await (await app.request('/api/study')).json()).breakMs).toBe(25 * MIN);
    expect(shown[0]).toBe('claude: 25분마다 쉬는 시간 알림');
    expect(events.list()[0]).toMatchObject({ tool: 'study_break', agent: 'claude' });

    // Out of range is refused and changes nothing.
    expect((await agent.callTool({ name: 'study_break', arguments: { minutes: 5 } })).isError).toBe(true);
    expect(study.breakAfter()).toBe(25 * MIN);

    const off = await agent.callTool({ name: 'study_break', arguments: { minutes: 0, agent: 'claude' } });
    expect(off.structuredContent).toMatchObject({ breakMinutes: null });
    expect(shown[1]).toBe('claude: 쉬는 시간 알림 끔');
  });

  it('lets an agent pick a tag from the list, and reports time by tag', async () => {
    const c = clock(at(9));
    const events = new EventStore(':memory:', c.now);
    const study = new StudyStore(':memory:', c.now);
    study.record(at(20, 0, 16), at(21, 0, 16), '글쓰기');
    const cards = new CardBus(c.now);
    const shown: string[] = [];
    cards.subscribe((card) => shown.push(card.title));
    const agent = await agentFor(createApp({ now: c.now, events, study, cards, sweepMs: 0 }));
    clients.push(agent);

    const picked = await agent.callTool({ name: 'study_tag', arguments: { tag: '개발', agent: 'claude' } });
    expect(picked.structuredContent).toMatchObject({ tag: '개발', tags: ['이력서 작성', '개발', '글쓰기', '책읽기'] });
    expect(shown).toEqual(['claude: 활동 개발']);
    expect(events.list()[0]).toMatchObject({ tool: 'study_tag', agent: 'claude' });

    const unknown = await agent.callTool({ name: 'study_tag', arguments: { tag: '수학' } });
    expect(unknown.isError).toBe(true);
    expect((unknown.content as { text: string }[])[0].text).toContain('개발');
    expect(study.tag()).toBe('개발');

    study.start();
    c.set(at(10, 30));
    const report = await agent.callTool({ name: 'study_report', arguments: {} });
    expect(report.structuredContent).toMatchObject({
      todayTags: [{ tag: '개발', minutes: 90 }],
      weekTags: [{ tag: '개발', minutes: 90 }, { tag: '글쓰기', minutes: 60 }],
    });
    const text = (report.content as { text: string }[])[0].text;
    expect(text).toContain('오늘 활동 개발 1시간 30분');
    expect(text).toContain('최근 7일 활동 개발 1시간 30분 · 글쓰기 1시간 0분');

    const history = await agent.callTool({ name: 'study_history', arguments: {} });
    expect(history.structuredContent).toMatchObject({ tags: [{ tag: '개발', minutes: 90 }, { tag: '글쓰기', minutes: 60 }] });
    expect((history.content as { text: string }[])[0].text).toContain('활동 개발 1시간 30분 · 글쓰기 1시간 0분');
  });

  it('reports the day and can show the report on the iPad', async () => {
    const c = clock(at(21));
    const study = new StudyStore(':memory:', c.now);
    study.record(at(20, 0, 16), at(21, 0, 16)); // yesterday 60 min
    study.record(at(19), at(20, 30)); // today 90 min
    const cards = new CardBus(c.now);
    const shown: string[][] = [];
    cards.subscribe((card) => shown.push(card.lines));
    const agent = await agentFor(createApp({ now: c.now, study, cards, sweepMs: 0 }));
    clients.push(agent);

    const res = await agent.callTool({ name: 'study_report', arguments: { show_on_ipad: true } });
    expect(res.structuredContent).toMatchObject({
      todayMinutes: 90,
      weekMinutes: 150,
      yesterdayMinutes: 60,
      pastAverageMinutes: 10,
      studyDays: 2,
      bestDay: { date: '2026-12-17', minutes: 90 },
    });
    expect(shown[0]).toContain('오늘 순공 1시간 30분 · 지난 6일 평균 10분 (+1시간 20분) · 어제 1시간 0분 (+30분)');
  });
});

describe('study_history tool', () => {
  const clients: Client[] = [];
  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
  });

  it('gives 순공 and AI time per day, goal days and the streak, and refuses a bad range', async () => {
    const c = clock(at(21));
    const study = new StudyStore(':memory:', c.now);
    study.record(at(20, 0, 15), at(21, 30, 15)); // Tue 90 min
    study.record(at(9, 0, 16), at(10, 0, 16)); // Wed 60 min
    study.record(at(14, 0, 16), at(14, 30, 16)); // Wed 30 min more
    study.record(at(19), at(19, 30)); // Thu (today) 30 min
    study.recordSession({ id: 'cc', agent: 'claude-code', title: '정리', started: at(22, 0, 16), ended: at(22, 45, 16) });
    study.setGoal(90);
    const agent = await agentFor(createApp({ now: c.now, study, sweepMs: 0 }));
    clients.push(agent);

    const res = await agent.callTool({ name: 'study_history', arguments: { from: '2026-12-14', to: '2026-12-17' } });
    expect(res.structuredContent).toMatchObject({
      from: '2026-12-14',
      to: '2026-12-17',
      studyMinutes: 210,
      studyDays: 3,
      goalDays: 2,
      goalMinutes: 90,
      streak: { current: 3, longest: 3 },
    });
    expect((res.structuredContent as { days: unknown[] }).days[2]).toEqual({ date: '2026-12-16', studyMinutes: 90, runs: 2, aiMinutes: 45, goalMet: true, tags: [{ tag: null, minutes: 90 }] });
    expect((res.content as { text: string }[])[0].text.split('\n')).toEqual([
      '2026-12-14 ~ 2026-12-17 순공 3시간 30분 · 공부한 날 3일 · 하루 평균 1시간 10분',
      '목표 1시간 30분 달성 2일',
      '연속 3일 · 최장 3일',
      '12-15 (화) 순공 1시간 30분 (1회) ✓',
      '12-16 (수) 순공 1시간 30분 (2회) · AI 45분 ✓',
      '12-17 (목) 순공 30분 (1회)',
    ]);

    // Default: the last 7 days up to today.
    const week = await agent.callTool({ name: 'study_history', arguments: {} });
    expect(week.structuredContent).toMatchObject({ from: '2026-12-11', to: '2026-12-17', studyMinutes: 210 });

    const bad = await agent.callTool({ name: 'study_history', arguments: { from: '2026-12-17', to: '2026-12-01' } });
    expect(bad.isError).toBe(true);
  });
});

describe('studyReport', () => {
  it('handles an empty week', () => {
    const s: StudySummary = {
      state: 'idle',
      at: '',
      runMs: 0,
      segmentMs: 0,
      todayMs: 0,
      week: Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-1${i}`, ms: 0 })),
      ai: { todayMs: 0, sessions: 0, open: 0 },
      goalMs: null,
      breakMs: 50 * 60_000,
      tag: null,
      tags: [],
      todayTags: [],
      weekTags: [],
    };
    const r = studyReport(s);
    expect(r.bestDay).toBeNull();
    expect(r.lines).toEqual(['지금: 쉬는 중', '오늘 순공 0분 · 지난 6일 평균 0분 (+0분)', '최근 7일 합계 0분 · 공부한 날 0일', '오늘 AI 세션 0분 (0회)']);
  });
});

describe('studyReport with a daily goal', () => {
  const base: StudySummary = {
    state: 'idle',
    at: '',
    runMs: 0,
    segmentMs: 0,
    todayMs: 90 * 60_000,
    // Two earlier days reached 2 hours; today has 90 minutes.
    week: Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-1${i}`, ms: i === 6 ? 90 * 60_000 : i === 1 || i === 3 ? 120 * 60_000 : 0 })),
    ai: { todayMs: 0, sessions: 0, open: 0 },
    goalMs: 120 * 60_000,
    breakMs: 50 * 60_000,
    tag: null,
    tags: [],
    todayTags: [],
    weekTags: [],
  };

  it('shows progress toward the goal, then 달성, with the goal days of the last 7', () => {
    const r = studyReport(base);
    expect(r).toMatchObject({ goalMinutes: 120, goalDays: 2 });
    expect(r.lines[2]).toBe('오늘 목표 2시간 · 75% (남은 30분) · 최근 7일 중 2일 달성');
    const week = base.week.map((d, i) => (i === 6 ? { ...d, ms: 125 * 60_000 } : d));
    const done = studyReport({ ...base, todayMs: 125 * 60_000, week });
    expect(done.goalDays).toBe(3);
    expect(done.lines[2]).toBe('오늘 목표 2시간 · 달성 · 최근 7일 중 3일 달성');
  });

  it('has no goal days without a goal', () => {
    const r = studyReport({ ...base, goalMs: null });
    expect(r.goalDays).toBeNull();
    expect(r.lines.join('\n')).not.toContain('목표');
  });
});

describe('AI sessions declared over MCP', () => {
  const clients: Client[] = [];
  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
  });

  it('lists open sessions (stale ones marked) and the ones that ended today', async () => {
    const c = clock(at(14));
    const study = new StudyStore(':memory:', c.now);
    study.recordSession({ id: 'yday', agent: 'claude', title: '어제 작업', started: at(20, 0, 16), ended: at(21, 0, 16) });
    study.recordSession({ id: 'done', agent: 'claude', title: '오전 정리', started: at(9), ended: at(10), summary: '끝' });
    study.startSession({ id: 'cc-2', agent: 'claude-code', title: '기록 탭 손보기' });
    c.set(at(1, 0, 16));
    study.startSession({ id: 'old', agent: 'codex', title: '잊은 세션' });
    c.set(at(15));
    const agent = await agentFor(createApp({ now: c.now, study, sweepMs: 0 }));
    clients.push(agent);

    const res = await agent.callTool({ name: 'session_list', arguments: {} });
    const { open, endedToday } = res.structuredContent as { open: { id: string; minutes: number; stale: boolean }[]; endedToday: { id: string; minutes: number }[] };
    expect(open.map((s) => [s.id, s.minutes, s.stale])).toEqual([
      ['cc-2', 60, false],
      ['old', 38 * 60, true],
    ]);
    expect(endedToday.map((s) => [s.id, s.minutes])).toEqual([['done', 60]]);
    expect((res.content as { text: string }[])[0].text.split('\n')).toEqual([
      '진행 중인 AI 세션 2개',
      '- 기록 탭 손보기 · claude-code · cc-2 · 진행 중 1시간 0분',
      '- 잊은 세션 · codex · old · 진행 중 38시간 0분 (12시간 넘음, 끝내 주세요)',
      '오늘 끝난 AI 세션 1개',
      '- 오전 정리 · claude · done · 끝 1시간 0분',
    ]);

    await agent.callTool({ name: 'session_end', arguments: { session: 'old' } });
    await agent.callTool({ name: 'session_end', arguments: { session: 'cc-2' } });
    const after = await agent.callTool({ name: 'session_list', arguments: {} });
    expect((after.content as { text: string }[])[0].text).toMatch(/^진행 중인 AI 세션이 없어요\.\n오늘 끝난 AI 세션 3개/);
  });

  it('counts a declared session from start to end, once with its own activity, and shows a card at the end', async () => {
    const c = clock(at(14));
    const events = new EventStore(':memory:', c.now);
    const study = new StudyStore(':memory:', c.now);
    const cards = new CardBus(c.now);
    const shown: { title: string; lines: string[] }[] = [];
    cards.subscribe((card) => shown.push({ title: card.title, lines: card.lines }));
    const app = createApp({ now: c.now, events, study, cards, sweepMs: 0 });
    const agent = await agentFor(app);
    clients.push(agent);
    const ai = async () => (await (await app.request('/api/study')).json()).ai;

    const start = await agent.callTool({ name: 'session_start', arguments: { title: '포트폴리오 README 정리', session: 'cc-1', agent: 'claude' } });
    expect(start.structuredContent).toMatchObject({ id: 'cc-1' });
    // Claude Code hook activity with the same session id, 30 minutes in: still one session.
    c.set(at(14, 30));
    events.add({ agent: 'claude', tool: 'Edit', input: 'README.md', session: 'cc-1', status: 'ok' });
    c.set(at(15, 10)); // 40 quiet minutes: a declared session stays open through gaps
    expect(await ai()).toEqual({ todayMs: 70 * MIN, sessions: 1, open: 1 });

    const end = await agent.callTool({ name: 'session_end', arguments: { session: 'cc-1', summary: '설치 방법과 스크린샷 추가', agent: 'claude' } });
    expect(end.structuredContent).toEqual({ id: 'cc-1', minutes: 70 });
    c.set(at(16));
    expect(await ai()).toEqual({ todayMs: 70 * MIN, sessions: 1, open: 0 });
    expect(shown.at(-1)).toEqual({ title: 'claude: AI 세션 끝 (1시간 10분)', lines: ['포트폴리오 README 정리', '설치 방법과 스크린샷 추가'] });

    const again = await agent.callTool({ name: 'session_end', arguments: { session: 'cc-1' } });
    expect(again.isError).toBe(true);
    expect((again.content as { text: string }[])[0].text).toBe('No open AI session "cc-1". No session is open.');

    // A wrong id names the sessions that are open.
    await agent.callTool({ name: 'session_start', arguments: { title: '테스트 보강', session: 'cc-9' } });
    const wrong = await agent.callTool({ name: 'session_end', arguments: { session: 'cc-8' } });
    expect((wrong.content as { text: string }[])[0].text).toBe('No open AI session "cc-8". Open sessions: "cc-9" (테스트 보강).');
  });

  it('keeps a finished session when its id is started again', async () => {
    const c = clock(at(9));
    const study = new StudyStore(':memory:', c.now);
    const app = createApp({ now: c.now, study, sweepMs: 0 });
    const agent = await agentFor(app);
    clients.push(agent);
    await agent.callTool({ name: 'session_start', arguments: { title: '오전', session: 'cc-2' } });
    c.set(at(10));
    await agent.callTool({ name: 'session_end', arguments: { session: 'cc-2', summary: '오전 정리' } });
    c.set(at(11));
    await agent.callTool({ name: 'session_start', arguments: { title: '오전', session: 'cc-2' } });
    c.set(at(11, 30));
    const end = await agent.callTool({ name: 'session_end', arguments: { session: 'cc-2' } });
    expect(end.structuredContent).toEqual({ id: 'cc-2', minutes: 30 });
    expect((await (await app.request('/api/study')).json()).ai).toEqual({ todayMs: 90 * MIN, sessions: 2, open: 0 });
  });

  it('makes up an id, and stops counting a session nobody ended after 12 hours', async () => {
    const c = clock(at(0, 0, 18));
    const study = new StudyStore(':memory:', c.now);
    const app = createApp({ now: c.now, study, sweepMs: 0 });
    const agent = await agentFor(app);
    clients.push(agent);
    const start = await agent.callTool({ name: 'session_start', arguments: { title: '잊어버린 세션' } });
    expect((start.structuredContent as { id: string }).id).toMatch(/^panel-/);
    c.set(at(20, 0, 18));
    expect((await (await app.request('/api/study')).json()).ai).toEqual({ todayMs: 12 * 60 * MIN, sessions: 1, open: 0 });
  });
});
