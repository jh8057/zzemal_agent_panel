import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { EventStore } from './events.js';
import { StudyStore } from './study.js';
import { parseDate, streak } from './studyHistory.js';

const MIN = 60_000;
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);

describe('study history', () => {
  it('lists runs, AI time and declared sessions per day', async () => {
    let t = at(20, 15).getTime();
    const now = () => new Date(t);
    const study = new StudyStore(':memory:', now);
    const events = new EventStore(':memory:', now);
    study.record(at(18, 9), at(18, 10, 30)); // 90 min
    study.record(at(18, 23, 30), at(19, 0, 30)); // 30 min on the 18th, 30 on the 19th
    study.record(at(20, 13), at(20, 13, 45)); // 45 min today
    events.add({ agent: 'claude', tool: 'Edit', input: 'x', session: 'cc', time: at(19, 10).toISOString(), status: 'ok' });
    events.add({ agent: 'claude', tool: 'Edit', input: 'y', session: 'cc', time: at(19, 10, 8).toISOString(), status: 'ok' });
    t = at(20, 11).getTime();
    const s = study.startSession({ agent: 'claude', title: 'README 정리', id: 'cc-2' });
    t = at(20, 12).getTime();
    study.endSession(s.id, '스크린샷 추가');
    t = at(20, 15).getTime();

    const app = createApp({ now, study, events, sweepMs: 0 });
    const res = await app.request('/api/study/history?from=2026-12-18&to=2026-12-21');
    expect(res.status).toBe(200);
    const h = await res.json();
    expect(h.from).toBe('2026-12-18');
    expect(h.to).toBe('2026-12-21');
    expect(h.days.map((d: { ms: number }) => d.ms / MIN)).toEqual([120, 30, 45, 0]);
    expect(h.days[0].runs.map((r: { ms: number }) => r.ms / MIN)).toEqual([90, 30]);
    expect(h.days[1].runs[0]).toMatchObject({ start: at(19, 0).toISOString(), end: at(19, 0, 30).toISOString() });
    expect(h.days[1].ai).toMatchObject({ ms: 8 * MIN, sessions: 1, declared: [] });
    expect(h.days[2].ai).toMatchObject({ ms: 60 * MIN, sessions: 1 });
    expect(h.days[2].ai.declared).toEqual([
      { id: 'cc-2', agent: 'claude', title: 'README 정리', started: at(20, 11).toISOString(), ended: at(20, 12).toISOString(), summary: '스크린샷 추가' },
    ]);
    expect(h.days[3]).toMatchObject({ ms: 0, runs: [], ai: { ms: 0, sessions: 0 } });
    expect(h.streak).toEqual({ current: 3, longest: 3 });
  });

  it('gives the spans for the day grid, leaving pauses out', async () => {
    let t = at(20, 9).getTime();
    const now = () => new Date(t);
    const study = new StudyStore(':memory:', now);
    const events = new EventStore(':memory:', now);
    study.start();
    t = at(20, 9, 20).getTime();
    study.pause();
    t = at(20, 9, 40).getTime();
    study.start();
    t = at(20, 10).getTime();
    study.stop();
    events.add({ agent: 'claude', tool: 'Edit', input: 'x', session: 'cc', time: at(20, 11).toISOString(), status: 'ok' });
    events.add({ agent: 'claude', tool: 'Edit', input: 'y', session: 'cc', time: at(20, 11, 5).toISOString(), status: 'ok' });
    t = at(20, 12).getTime();
    const app = createApp({ now, study, events, sweepMs: 0 });
    const h = await (await app.request('/api/study/history?from=2026-12-20&to=2026-12-20')).json();
    expect(h.days[0].runs).toHaveLength(1);
    expect(h.days[0].start).toBe(at(20, 0).toISOString());
    expect(h.days[0].spans).toEqual({
      study: [
        { start: at(20, 9).toISOString(), end: at(20, 9, 20).toISOString() },
        { start: at(20, 9, 40).toISOString(), end: at(20, 10).toISOString() },
      ],
      ai: [{ start: at(20, 11).toISOString(), end: at(20, 11, 5).toISOString() }],
    });
  });

  it('counts an event at midnight only on its own day, and drops a forgotten open session after 12 hours', async () => {
    const now = () => at(20, 15);
    const study = new StudyStore(':memory:', () => at(1, 9));
    study.startSession({ agent: 'claude', title: '잊어버린 세션', id: 'old' }); // 1 Dec 09:00, never ended
    const events = new EventStore(':memory:', now);
    events.add({ agent: 'claude', tool: 'Edit', input: 'x', session: 'm', time: at(18, 0).toISOString(), status: 'ok', durationMs: MIN });
    const app = createApp({ now, study: new StudyStore(':memory:', now), events, sweepMs: 0 });
    const h = await (await app.request('/api/study/history?from=2026-12-17&to=2026-12-18')).json();
    expect(h.days[0].ai).toMatchObject({ ms: 0, sessions: 0 });
    expect(h.days[1].ai).toMatchObject({ ms: MIN, sessions: 1 });

    const { studyHistory } = await import('./studyHistory.js');
    const h2 = studyHistory(study, events, at(1, 0), at(21, 0), at(20, 15));
    expect(h2.days[0].ai.declared.map((d: { id: string }) => d.id)).toEqual(['old']);
    expect(h2.days.slice(1).every((d) => d.ai.declared.length === 0)).toBe(true);
  });

  it('refuses bad or too long ranges', async () => {
    const app = createApp({ sweepMs: 0 });
    for (const q of ['', '?from=2026-12-01', '?from=2026-13-01&to=2026-12-02', '?from=2026-12-10&to=2026-12-01', '?from=2026-10-01&to=2026-12-31']) {
      expect((await app.request(`/api/study/history${q}`)).status).toBe(400);
    }
  });

  it('counts the streak from yesterday while today has nothing yet, and finds the longest', () => {
    const study = new StudyStore(':memory:', () => at(20, 8));
    for (const d of [1, 2, 3, 4, 10, 18, 19]) study.record(at(d, 20), at(d, 21));
    expect(streak(study, at(20, 8))).toEqual({ current: 2, longest: 4 });
    expect(streak(new StudyStore(':memory:'), at(20, 8))).toEqual({ current: 0, longest: 0 });
  });

  it('parses only real dates', () => {
    expect(parseDate('2026-02-28')).toEqual(new Date(2026, 1, 28));
    expect(parseDate('2026-02-30')).toBeUndefined();
    expect(parseDate('20261201')).toBeUndefined();
  });
});
