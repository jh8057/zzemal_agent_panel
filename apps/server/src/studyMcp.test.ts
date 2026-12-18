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
      pastAverageMinutes: 10,
      studyDays: 2,
      bestDay: { date: '2026-12-17', minutes: 90 },
    });
    expect(shown[0]).toContain('오늘 순공 1시간 30분 · 지난 6일 평균 10분 (+1시간 20분)');
  });
});

describe('studyReport', () => {
  it('handles an empty week', () => {
    const s: StudySummary = {
      state: 'idle',
      at: '',
      runMs: 0,
      todayMs: 0,
      week: Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-1${i}`, ms: 0 })),
      ai: { todayMs: 0, sessions: 0 },
    };
    const r = studyReport(s);
    expect(r.bestDay).toBeNull();
    expect(r.lines).toEqual(['지금: 쉬는 중', '오늘 순공 0분 · 지난 6일 평균 0분 (+0분)', '최근 7일 합계 0분 · 공부한 날 0일', '오늘 AI 세션 0분 (0회)']);
  });
});
