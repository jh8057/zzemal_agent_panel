import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { EventStore } from './events.js';
import { StudyStore } from './study.js';
import { lastDays, parseRange, workLog } from './workLog.js';

const MIN = 60_000;
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);

function seed(now: Date) {
  const events = new EventStore(':memory:', () => now);
  const study = new StudyStore(':memory:', () => now);
  study.recordSession({
    id: 'cc-1',
    agent: 'claude-code',
    title: 'README 정리',
    started: at(15, 14),
    ended: at(15, 15, 10),
    summary: '설치 방법과\n스크린샷 추가',
  });
  study.recordSession({ id: 'cc-2', agent: 'claude-code', title: '# 기록 탭 *설계*', started: at(16, 21), ended: at(16, 21, 45) });
  // Activity with no declared session on the 17th: 20 minutes of work.
  events.add({ agent: 'claude', tool: 'Edit', input: 'x', status: 'ok', time: at(17, 9).toISOString() });
  events.add({ agent: 'claude', tool: 'Edit', input: 'y', status: 'ok', time: at(17, 9, 10).toISOString() });
  events.add({ agent: 'claude', tool: 'Edit', input: 'z', status: 'ok', time: at(17, 9, 20).toISOString() });
  study.record(at(15, 20), at(15, 21, 30));
  return { events, study };
}

describe('workLog', () => {
  it('writes totals, then each day with AI time, its 순공 and its declared sessions', () => {
    const now = at(18, 12);
    const { events, study } = seed(now);
    const log = workLog(study, events, at(14, 0), at(18, 0), now);
    expect(log).toMatchObject({ from: '2026-12-14', to: '2026-12-18', aiMs: 135 * MIN, sessions: 3, declared: 2, studyMs: 90 * MIN, aiDays: 3 });
    expect(log.markdown).toBe(
      [
        '# AI 작업 기록 (2026-12-14 ~ 2026-12-18)',
        '',
        '- AI 세션 2시간 15분 · 3회 · 3일',
        '- 제목을 남긴 세션 2개',
        '- 같은 기간 순공 1시간 30분',
        '',
        '## 2026-12-15 (화) · AI 1시간 10분 · 1회 · 순공 1시간 30분',
        '',
        '- **README 정리** · claude-code · 14:00–15:10 (1시간 10분)',
        '  - 설치 방법과 스크린샷 추가',
        '',
        '## 2026-12-16 (수) · AI 45분 · 1회',
        '',
        '- **\\# 기록 탭 \\*설계\\*** · claude-code · 21:00–21:45 (45분)',
        '',
        '## 2026-12-17 (목) · AI 20분 · 1회',
        '',
        '- 제목 없이 기록된 작업만 있어요.',
        '',
      ].join('\n'),
    );
  });

  it('counts a session across midnight once in the range total, and on both days', () => {
    const now = at(18, 12);
    const events = new EventStore(':memory:', () => now);
    const study = new StudyStore(':memory:', () => now);
    study.recordSession({ id: 'late', agent: 'claude-code', title: '밤샘 정리', started: at(16, 23, 30), ended: at(17, 0, 30) });
    const log = workLog(study, events, at(16, 0), at(17, 0), now);
    expect(log).toMatchObject({ aiMs: 60 * MIN, sessions: 1, declared: 1, aiDays: 2 });
    expect(log.markdown).toContain('- AI 세션 1시간 0분 · 1회 · 2일');
    expect(log.markdown).toContain('## 2026-12-16 (수) · AI 30분 · 1회');
    expect(log.markdown).toContain('## 2026-12-17 (목) · AI 30분 · 1회');
  });

  it('says so when the range has no AI work', () => {
    const now = at(18, 12);
    const log = workLog(new StudyStore(':memory:'), new EventStore(':memory:'), at(1, 0), at(7, 0), now);
    expect(log.aiDays).toBe(0);
    expect(log.markdown).toContain('이 기간에는 AI 세션 기록이 없어요.');
  });

  it('parses ranges like the history API', () => {
    expect(parseRange('2026-12-01', '2026-12-31')).toEqual({ from: at(1, 0), to: at(31, 0) });
    expect(parseRange('2026-12-05', '2026-12-01')).toEqual({ error: 'bad_range' });
    expect(parseRange('2026-02-30', '2026-03-01')).toEqual({ error: 'bad_range' });
    expect(parseRange('2026-01-01', '2026-12-31')).toEqual({ error: 'range_too_long' });
    expect(lastDays(at(18, 12), 7)).toEqual({ from: at(12, 0), to: at(18, 0) });
  });
});

describe('work log API and MCP tool', () => {
  const clients: Client[] = [];
  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
  });

  it('serves the log over GET /api/study/worklog and checks the range', async () => {
    const now = at(18, 12);
    const { events, study } = seed(now);
    const app = createApp({ now: () => now, events, study, sweepMs: 0 });
    const res = await app.request('/api/study/worklog?from=2026-12-15&to=2026-12-15');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.markdown).toContain('**README 정리**');
    expect(body.aiDays).toBe(1);
    expect((await app.request('/api/study/worklog?from=2026-12-15')).status).toBe(400);
    expect(await (await app.request('/api/study/worklog?from=2026-01-01&to=2026-12-31')).json()).toEqual({ error: 'range_too_long' });
  });

  it('gives agents the last 7 days by default, or a range they ask for', async () => {
    const now = at(18, 12);
    const { events, study } = seed(now);
    const app = createApp({ now: () => now, events, study, sweepMs: 0 });
    const transport = new StreamableHTTPClientTransport(new URL('http://panel.test/mcp'), {
      fetch: (url, init) => Promise.resolve(app.fetch(new Request(url, init))),
    });
    const agent = new Client({ name: 'test-agent', version: '0' });
    await agent.connect(transport);
    clients.push(agent);

    const week = await agent.callTool({ name: 'work_log', arguments: {} });
    expect(week.structuredContent).toMatchObject({ from: '2026-12-12', to: '2026-12-18', aiMinutes: 135, declared: 2 });
    expect((week.content as { text: string }[])[0].text).toContain('# AI 작업 기록 (2026-12-12 ~ 2026-12-18)');

    const one = await agent.callTool({ name: 'work_log', arguments: { from: '2026-12-16', to: '2026-12-16' } });
    expect(one.structuredContent).toMatchObject({ aiMinutes: 45, declared: 1 });

    const bad = await agent.callTool({ name: 'work_log', arguments: { from: '2026-12-18', to: '2026-12-01' } });
    expect(bad.isError).toBe(true);
  });
});
