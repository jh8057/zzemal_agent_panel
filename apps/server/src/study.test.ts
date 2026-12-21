import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { EventStore, type ActivityEvent } from './events.js';
import { aiTime, StudyStore } from './study.js';

const MIN = 60_000;
/** Local time on 17 Dec 2026, so tests hold in any time zone. */
const at = (h: number, m = 0, day = 17) => new Date(2026, 11, day, h, m);

function clock(start: Date) {
  let t = start.getTime();
  return { now: () => new Date(t), set: (d: Date) => void (t = d.getTime()) };
}

describe('StudyStore', () => {
  it('starts, pauses, resumes and stops, counting only time spent studying', () => {
    const c = clock(at(9));
    const s = new StudyStore(':memory:', c.now);
    expect(s.state()).toBe('idle');
    expect(s.start()).toBe('running');
    c.set(at(9, 30));
    expect(s.pause()).toBe('paused');
    c.set(at(10));
    expect(s.summary()).toMatchObject({ state: 'paused', runMs: 30 * MIN, segmentMs: 0, todayMs: 30 * MIN });
    s.start();
    c.set(at(10, 15));
    // segmentMs counts only since resuming, for the break nudge.
    expect(s.summary()).toMatchObject({ state: 'running', runMs: 45 * MIN, segmentMs: 15 * MIN, todayMs: 45 * MIN });
    expect(s.stop()).toBe('idle');
    c.set(at(11));
    expect(s.summary()).toMatchObject({ state: 'idle', runMs: 0, segmentMs: 0, todayMs: 45 * MIN });
  });

  it('does nothing odd on repeated presses', () => {
    const c = clock(at(9));
    const s = new StudyStore(':memory:', c.now);
    s.start();
    s.start();
    c.set(at(9, 10));
    s.pause();
    s.pause();
    s.stop();
    s.stop();
    expect(s.summary().todayMs).toBe(10 * MIN);
  });

  it('splits a run across midnight and keeps a 7-day week', () => {
    const c = clock(at(23, 30, 16));
    const s = new StudyStore(':memory:', c.now);
    s.start();
    c.set(at(0, 45, 17));
    const sum = s.summary();
    expect(sum.week).toHaveLength(7);
    expect(sum.week[6]).toEqual({ date: '2026-12-17', ms: 45 * MIN });
    expect(sum.week[5]).toEqual({ date: '2026-12-16', ms: 30 * MIN });
    expect(sum.week[0].date).toBe('2026-12-11');
    expect(sum.runMs).toBe(75 * MIN);
  });

  it('keeps sessions across restarts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'study-'));
    try {
      const c = clock(at(9));
      const first = new StudyStore(join(dir, 'panel.sqlite'), c.now);
      first.start();
      first.close();
      c.set(at(9, 20));
      const second = new StudyStore(join(dir, 'panel.sqlite'), c.now);
      expect(second.summary()).toMatchObject({ state: 'running', todayMs: 20 * MIN });
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('aiTime', () => {
  const ev = (h: number, m: number, over: Partial<ActivityEvent> = {}): ActivityEvent => ({
    id: 0,
    time: at(h, m).toISOString(),
    agent: 'claude',
    tool: 'Bash',
    input: '',
    status: 'ok',
    kind: 'tool',
    ...over,
  });

  it('measures each session from first to last event and splits on long gaps', () => {
    const events = [
      ev(9, 0, { session: 'a' }),
      ev(9, 5, { session: 'a' }),
      ev(9, 12, { session: 'a', durationMs: 3 * MIN }), // ends 9:15
      ev(9, 40, { session: 'a' }), // gap 25 min: new session (length 0)
      ev(9, 41, { session: 'a' }),
      ev(10, 0, { session: 'b' }),
      ev(10, 8, { session: 'b' }),
      ev(10, 5, { agent: 'panel' }), // button presses are not AI work
    ];
    expect(aiTime(events, at(0), at(12))).toEqual({ todayMs: 15 * MIN + 1 * MIN + 8 * MIN, sessions: 3, open: 0 });
  });

  it('groups by agent when there is no session id', () => {
    const events = [ev(9, 0, { agent: 'nightly' }), ev(9, 6, { agent: 'nightly' }), ev(9, 3, { agent: 'home' }), ev(9, 9, { agent: 'home' })];
    expect(aiTime(events, at(0), at(12))).toEqual({ todayMs: 12 * MIN, sessions: 2, open: 0 });
  });
});

describe('daily goal', () => {
  it('is stored, kept across restarts, range-checked and cleared', () => {
    const dir = mkdtempSync(join(tmpdir(), 'study-'));
    try {
      const first = new StudyStore(join(dir, 'panel.sqlite'));
      expect(first.goal()).toBeNull();
      expect(first.setGoal(120)).toBe(true);
      first.close();
      const second = new StudyStore(join(dir, 'panel.sqlite'));
      expect(second.goal()).toBe(120 * MIN);
      expect(second.summary().goalMs).toBe(120 * MIN);
      expect(second.setGoal(5)).toBe(false);
      expect(second.setGoal(17 * 60)).toBe(false);
      expect(second.setGoal(30.5)).toBe(false);
      expect(second.goal()).toBe(120 * MIN);
      expect(second.setGoal(null)).toBe(true);
      expect(second.goal()).toBeNull();
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is set over the API and comes back in the summary and history', async () => {
    const c = clock(at(9));
    const study = new StudyStore(':memory:', c.now);
    const app = createApp({ now: c.now, events: new EventStore(':memory:', c.now), study, sweepMs: 0 });
    const put = (body: unknown) =>
      app.request('/api/study/goal', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

    const set = await put({ minutes: 90 });
    expect(set.status).toBe(200);
    expect((await set.json()).goalMs).toBe(90 * MIN);
    expect((await (await app.request('/api/study')).json()).goalMs).toBe(90 * MIN);
    expect((await (await app.request('/api/study/history?from=2026-12-17&to=2026-12-17')).json()).goalMs).toBe(90 * MIN);
    expect((await put({ minutes: 'lots' })).status).toBe(400);
    expect((await put({ minutes: 3 })).status).toBe(400);
    expect((await put({})).status).toBe(400);
    expect((await (await put({ minutes: null })).json()).goalMs).toBeNull();
  });
});

describe('break nudge setting', () => {
  it('defaults to 50 minutes, can be changed or turned off, and is range-checked', async () => {
    const c = clock(at(9));
    const study = new StudyStore(':memory:', c.now);
    const app = createApp({ now: c.now, events: new EventStore(':memory:', c.now), study, sweepMs: 0 });
    const put = (body: unknown) =>
      app.request('/api/study/break', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

    expect((await (await app.request('/api/study')).json()).breakMs).toBe(50 * MIN);
    expect((await (await put({ minutes: 25 })).json()).breakMs).toBe(25 * MIN);
    expect(study.breakAfter()).toBe(25 * MIN);
    expect((await (await put({ minutes: 0 })).json()).breakMs).toBeNull();
    expect((await put({ minutes: 5 })).status).toBe(400);
    expect((await put({ minutes: 200 })).status).toBe(400);
    expect((await put({ minutes: null })).status).toBe(400);
    expect((await put({ minutes: 30.5 })).status).toBe(400);
    expect(study.breakAfter()).toBeNull();
  });
});

describe('study API', () => {
  it('runs the timer and reports AI time from today\'s activity', async () => {
    const c = clock(at(9));
    const events = new EventStore(':memory:', c.now);
    const study = new StudyStore(':memory:', c.now);
    const app = createApp({ now: c.now, events, study, sweepMs: 0 });
    events.add({ agent: 'claude', tool: 'Bash', input: 'x', session: 's1', time: at(8, 0).toISOString(), status: 'ok' });
    events.add({ agent: 'claude', tool: 'Bash', input: 'y', session: 's1', time: at(8, 8).toISOString(), status: 'ok' });

    const post = (a: string) => app.request(`/api/study/${a}`, { method: 'POST' });
    expect((await (await post('start')).json()).state).toBe('running');
    c.set(at(9, 25));
    const body = await (await app.request('/api/study')).json();
    expect(body).toMatchObject({ state: 'running', runMs: 25 * MIN, todayMs: 25 * MIN, ai: { todayMs: 8 * MIN, sessions: 1 } });
    expect(body.at).toBe(at(9, 25).toISOString());
    expect((await (await post('stop')).json()).state).toBe('idle');
    expect((await post('explode')).status).toBe(404);
  });

  it('counts work that started before midnight, and every event on a busy day', async () => {
    const c = clock(at(0, 30));
    const events = new EventStore(':memory:', c.now);
    const study = new StudyStore(':memory:', c.now);
    const app = createApp({ now: c.now, events, study, sweepMs: 0 });
    // 23:55 yesterday, ran 10 minutes: 5 of them are today.
    events.add({ agent: 'claude', tool: 'Bash', input: 'x', session: 'late', time: new Date(at(0).getTime() - 5 * MIN).toISOString(), status: 'ok', durationMs: 10 * MIN });
    // More than 5,000 events today, then one more session at the end that must still count.
    for (let i = 0; i < 5100; i++) events.add({ agent: 'claude', tool: 'Read', input: 'f', session: 'busy', time: at(0, 10).toISOString(), status: 'ok' });
    events.add({ agent: 'claude', tool: 'Read', input: 'f', session: 'last', time: at(0, 20).toISOString(), status: 'ok', durationMs: 2 * MIN });

    const body = await (await app.request('/api/study')).json();
    expect(body.ai).toEqual({ todayMs: 7 * MIN, sessions: 3, open: 0 });
  });
});
