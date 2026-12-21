import { act } from '@testing-library/react';
import type { ActivityEvent } from './api';

/** Minimal EventSource stand-in: jsdom has none. */
export class FakeEventSource {
  static last: FakeEventSource | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private handlers = new Map<string, (m: MessageEvent) => void>();
  constructor(public url: string) {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, fn: (m: MessageEvent) => void) {
    this.handlers.set(type, fn);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: unknown) {
    act(() => this.handlers.get(type)?.(new MessageEvent(type, { data: JSON.stringify(data) })));
  }
}

export const ev = (id: number, over: Partial<ActivityEvent> = {}): ActivityEvent => ({
  id,
  time: '2026-12-15T00:00:00Z',
  agent: 'nightly-builder',
  tool: 'npm.test',
  input: 'apps/server',
  status: 'running',
  ...over,
});

export const study = {
  state: 'idle',
  at: '2026-12-15T00:00:00Z',
  runMs: 0,
  todayMs: 45 * 60_000,
  week: ['09', '10', '11', '12', '13', '14', '15'].map((d, i) => ({ date: `2026-12-${d}`, ms: i * 10 * 60_000 })),
  ai: { todayMs: 90 * 60_000, sessions: 2 },
};

/** fetch mock that answers the panel's API routes with fake data. */
export const apiFetch = async (url: string) => {
  const body = url === '/api/panel' ? { buttons: [] } : url.startsWith('/api/study') ? study : url === '/api/routines' ? { today: '2026-12-15', routines: [] } : { ok: true };
  return new Response(JSON.stringify(body), { status: 200 });
};
