import type { EventStore } from './events.js';

const SAMPLES = [
  { agent: 'nightly-builder', tool: 'git.pull', input: 'zzemal_agent_panel main' },
  { agent: 'nightly-builder', tool: 'npm.test', input: 'apps/server, apps/web' },
  { agent: 'dashboard-agent', tool: 'calendar.list_events', input: '오늘 일정' },
  { agent: 'records-agent', tool: 'notes.summarize', input: '이번 주 기록 12개' },
  { agent: 'home-agent', tool: 'lamp.set_color', input: '따뜻한 흰색, 40%' },
  { agent: 'nightly-builder', tool: 'github.open_pr', input: 'feat/activity-timeline' },
];

export type FakeEventOptions = {
  intervalMs?: number;
  /** Fake approval requests time out (rejected) after this long, so they do not pile up. */
  approvalTimeoutMs?: number;
  /** 0..1, injectable for tests. */
  random?: () => number;
};

/**
 * Made-up agent activity for `npm run demo` only: every `intervalMs` a call starts as running, and after a short delay
 * it finishes ok, fails, or waits for approval. Returns a stop function.
 */
export function startFakeEvents(store: EventStore, options: FakeEventOptions = {}): () => void {
  const intervalMs = options.intervalMs ?? 8000;
  const random = options.random ?? Math.random;
  const approvalTimeoutMs = options.approvalTimeoutMs ?? 60_000;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const tick = () => {
    const sample = SAMPLES[Math.floor(random() * SAMPLES.length) % SAMPLES.length];
    const started = store.add(sample);
    const durationMs = 300 + Math.floor(random() * 2700);
    const outcome = random();
    const done = setTimeout(() => {
      timers.delete(done);
      if (outcome < 0.15) store.update(started.id, { status: 'error', error: '가짜 실패: 시간 초과', durationMs });
      else if (outcome < 0.25) {
        store.update(started.id, { status: 'waiting_approval' });
        const expire = setTimeout(() => {
          timers.delete(expire);
          if (store.get(started.id)?.status === 'waiting_approval') {
            store.update(started.id, { status: 'error', error: '가짜 승인 요청: 시간 초과로 거부' });
          }
        }, approvalTimeoutMs);
        timers.add(expire);
      }
      else store.update(started.id, { status: 'ok', result: '가짜 결과: 완료', durationMs });
    }, Math.min(durationMs, intervalMs / 2));
    timers.add(done);
  };

  const loop = setInterval(tick, intervalMs);
  return () => {
    clearInterval(loop);
    for (const t of timers) clearTimeout(t);
    timers.clear();
  };
}
