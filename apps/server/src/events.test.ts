import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import { EventStore, type ActivityEvent } from './events.js';
import { startFakeEvents } from './fakeEvents.js';
import { parsePanelConfig } from './panel.js';
import { McpHub } from './mcp.js';
import { createFakeMcpServer } from './__fixtures__/fakeMcp.js';

const fixed = () => new Date('2026-12-15T00:00:00Z');

describe('EventStore', () => {
  it('adds, updates and lists events newest first', () => {
    const store = new EventStore(':memory:', fixed);
    const a = store.add({ agent: 'a', tool: 't1', input: 'x' });
    store.add({ agent: 'b', tool: 't2', input: 'y' });
    expect(a).toEqual({ id: 1, time: '2026-12-15T00:00:00.000Z', agent: 'a', tool: 't1', input: 'x', status: 'running', kind: 'tool' });
    expect(store.update(a.id, { status: 'ok', result: 'done', durationMs: 42 })).toMatchObject({ status: 'ok', result: 'done', durationMs: 42 });
    expect(store.list().map((e) => e.id)).toEqual([2, 1]);
    expect(store.list(1)).toHaveLength(1);
    expect(store.update(99, { status: 'ok' })).toBeUndefined();
  });

  it('keeps open calls in the snapshot even when they are older than the limit', () => {
    const store = new EventStore(':memory:', fixed);
    const waiting = store.add({ agent: 'a', tool: 'approve-me', input: 'x', status: 'waiting_approval' });
    for (let i = 0; i < 5; i++) store.add({ agent: 'a', tool: 't', input: 'x', status: 'ok' });
    expect(store.list(3).map((e) => e.id)).not.toContain(waiting.id);
    const snap = store.snapshot(3);
    expect(snap.map((e) => e.id)).toEqual([6, 5, 4, waiting.id]);
    expect(store.listOpen().map((e) => e.id)).toEqual([waiting.id]);
  });

  it('notifies subscribers on add and update', () => {
    const store = new EventStore(':memory:', fixed);
    const seen: ActivityEvent[] = [];
    const off = store.subscribe((e) => seen.push(e));
    const e = store.add({ agent: 'a', tool: 't', input: 'x' });
    store.update(e.id, { status: 'error', error: 'boom' });
    off();
    store.add({ agent: 'a', tool: 't', input: 'x' });
    expect(seen.map((s) => s.status)).toEqual(['running', 'error']);
  });

  it('clips long text', () => {
    const store = new EventStore(':memory:', fixed);
    expect(store.add({ agent: 'a', tool: 't', input: 'x'.repeat(3000) }).input).toHaveLength(1500);
  });

  it('persists to a file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'panel-'));
    try {
      const path = join(dir, 'sub', 'panel.sqlite');
      const first = new EventStore(path, fixed);
      first.add({ agent: 'a', tool: 't', input: 'x' });
      first.close();
      const second = new EventStore(path, fixed);
      expect(second.list()).toHaveLength(1);
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('fake event generator', () => {
  afterEach(() => vi.useRealTimers());

  it('starts calls and finishes them with each outcome', () => {
    vi.useFakeTimers();
    const store = new EventStore(':memory:', fixed);
    const rolls = [0, 0, 0.9, 0.2, 0, 0.1, 0.4, 0, 0.2];
    let i = 0;
    const stop = startFakeEvents(store, { intervalMs: 1000, random: () => rolls[i++ % rolls.length] });
    vi.advanceTimersByTime(3500);
    stop();
    vi.advanceTimersByTime(5000);
    expect(store.list().map((e) => e.status).sort()).toEqual(['error', 'ok', 'waiting_approval']);
  });

  it('times out fake approval requests', () => {
    vi.useFakeTimers();
    const store = new EventStore(':memory:', fixed);
    const rolls = [0, 0, 0.2];
    let i = 0;
    const stop = startFakeEvents(store, { intervalMs: 1000, approvalTimeoutMs: 5000, random: () => rolls[i++ % rolls.length] });
    vi.advanceTimersByTime(1500);
    stop();
    expect(store.get(1)?.status).toBe('waiting_approval');
    const store2 = new EventStore(':memory:', fixed);
    i = 0;
    const stop2 = startFakeEvents(store2, { intervalMs: 1000, approvalTimeoutMs: 5000, random: () => rolls[i++ % rolls.length] });
    vi.advanceTimersByTime(1000 + 300 + 5000);
    stop2();
    expect(store2.get(1)).toMatchObject({ status: 'error', error: '가짜 승인 요청: 시간 초과로 거부' });
  });
});

describe('events API', () => {
  const panel = parsePanelConfig(
    { servers: { fake: { builtin: 'fake', allow: ['mood_lamp'] } }, buttons: [{ id: 'lamp', label: '무드등', tool: 'fake/mood_lamp' }] },
    { builtins: ['fake'] },
  );

  it('records button presses as activity events', async () => {
    const events = new EventStore(':memory:', fixed);
    const mcp = new McpHub(panel.servers, { builtins: { fake: () => createFakeMcpServer(fixed) } });
    const app = createApp({ panel, events, now: fixed, mcp });
    await app.request('/api/actions/lamp', { method: 'POST' });
    const body = await (await app.request('/api/events')).json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0]).toMatchObject({ agent: 'panel', tool: 'fake/mood_lamp', input: '무드등', status: 'ok' });
    expect(body.events[0].result).toContain('켰어요');
  });

  it('streams a snapshot and then live events over SSE', async () => {
    const events = new EventStore(':memory:', fixed);
    events.add({ agent: 'a', tool: 'old', input: 'x' });
    const app = createApp({ events, now: fixed });
    const controller = new AbortController();
    const res = await app.request('/api/events/stream', { signal: controller.signal });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const readUntil = async (needle: string) => {
      while (!text.includes(needle)) {
        const { done, value } = await reader.read();
        if (done) throw new Error(`stream ended before ${needle}`);
        text += decoder.decode(value, { stream: true });
      }
    };
    events.add({ agent: 'b', tool: 'new', input: 'y' });
    await readUntil('"tool":"new"');
    expect(text.indexOf('event: snapshot')).toBe(0);
    expect(text).toMatch(/event: snapshot\ndata: .*"tool":"old"/);
    expect(text).toMatch(/event: event\ndata: .*"tool":"new"/);
    expect(text).toContain('id: 2');
    await reader.cancel();
    controller.abort();
  });
});

describe('EventStore columns added later', () => {
  it('keeps kind, session and detail, and upgrades an older database file', async () => {
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');
    const path = join(mkdtempSync(join(tmpdir(), 'panel-')), 'old.sqlite');
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, time TEXT NOT NULL, agent TEXT NOT NULL,
      tool TEXT NOT NULL, input TEXT NOT NULL, status TEXT NOT NULL, result TEXT, error TEXT, duration_ms INTEGER)`);
    old.exec(`INSERT INTO events (time, agent, tool, input, status) VALUES ('2026-01-01T00:00:00.000Z', 'a', 't', 'x', 'ok')`);
    old.close();

    const store = new EventStore(path);
    expect(store.list()[0]).toMatchObject({ input: 'x', kind: 'tool' });
    const added = store.add({ agent: 'a', tool: '요청', input: 'hi', kind: 'prompt', session: 's1', detail: 'raw' });
    expect(store.get(added.id)).toMatchObject({ kind: 'prompt', session: 's1', detail: 'raw' });
    store.close();
  });
});
