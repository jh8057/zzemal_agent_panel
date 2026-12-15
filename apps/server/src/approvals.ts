import type { ActivityEvent, EventStore } from './events.js';

export type Decision = 'allow' | 'reject';
export type ApprovalOutcome = { decision: Decision; reason: 'ipad' | 'timeout' | 'cancelled' };

export type ApprovalRequest = { agent: string; title: string; detail?: string };

const RESULT: Record<ApprovalOutcome['reason'], Record<Decision, string>> = {
  ipad: { allow: '허용됨', reject: '거부됨' },
  timeout: { allow: '허용됨', reject: '시간 초과로 거부' },
  cancelled: { allow: '허용됨', reject: '요청이 취소됨' },
};

/**
 * Approval requests, kept as activity events with status `waiting_approval` so the iPad shows them
 * (and jumps to them). Anything not explicitly allowed on the iPad counts as rejected.
 */
export class Approvals {
  private waiters = new Map<number, (outcome: ApprovalOutcome) => void>();

  constructor(private events: EventStore, private now: () => Date = () => new Date()) {}

  /** Adds a request and waits for a decision, the timeout, or `signal` aborting. */
  request(req: ApprovalRequest, options: { timeoutMs: number; signal?: AbortSignal }): Promise<ApprovalOutcome> {
    const input = req.detail ? `${req.title} — ${req.detail}` : req.title;
    const event = this.events.add({ agent: req.agent, tool: 'request_approval', input, status: 'waiting_approval' });
    return new Promise((resolve) => {
      const finish = (outcome: ApprovalOutcome) => {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
        this.waiters.delete(event.id);
        resolve(outcome);
      };
      const timer = setTimeout(() => this.settle(event.id, 'reject', 'timeout'), options.timeoutMs);
      const onAbort = () => this.settle(event.id, 'reject', 'cancelled');
      this.waiters.set(event.id, finish);
      if (options.signal?.aborted) onAbort();
      else options.signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  /** Decision from the iPad. Returns the updated event, or undefined if nothing is waiting under this id. */
  decide(id: number, decision: Decision): ActivityEvent | undefined {
    return this.settle(id, decision, 'ipad');
  }

  private settle(id: number, decision: Decision, reason: ApprovalOutcome['reason']): ActivityEvent | undefined {
    const current = this.events.get(id);
    if (!current || current.status !== 'waiting_approval') return undefined;
    const durationMs = this.now().getTime() - Date.parse(current.time);
    const text = RESULT[reason][decision];
    const updated = this.events.update(
      id,
      decision === 'allow'
        ? { status: 'ok', result: text, durationMs: Math.max(0, durationMs) }
        : { status: 'error', error: text, durationMs: Math.max(0, durationMs) },
    );
    this.waiters.get(id)?.({ decision, reason });
    return updated;
  }
}
