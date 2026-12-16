import { describe, expect, it } from 'vitest';
import { buildTurns, IDLE_AFTER_MS, RECENT_MS, splitAgent, STALE_MS, summarizeSessions, turnState } from './conversation';
import { ev } from './test-utils';

const at = (min: number) => new Date(Date.UTC(2026, 11, 15, 0, min)).toISOString();

describe('buildTurns', () => {
  it('splits a session into turns at each request and closes a turn at the answer', () => {
    const s = { agent: 'claude · app', session: 's1' };
    const turns = buildTurns([
      ev(1, { ...s, kind: 'prompt', input: 'one' }),
      ev(2, { ...s, tool: 'Read' }),
      ev(3, { ...s, kind: 'reply', input: 'done one' }),
      ev(4, { ...s, tool: 'Bash' }), // after an answer without a new request: its own turn
      ev(5, { ...s, kind: 'prompt', input: 'two' }),
      ev(6, { agent: 'claude · other', session: 's2', tool: 'Grep' }),
    ]);
    expect(turns.map((t) => [t.group, t.prompt?.input, t.steps.map((x) => x.id), t.reply?.input])).toEqual([
      ['s2', undefined, [6], undefined],
      ['s1', 'two', [], undefined],
      ['s1', undefined, [4], undefined],
      ['s1', 'one', [2], 'done one'],
    ]);
  });

  it('groups agents without sessions, starting over after a quiet gap', () => {
    const turns = buildTurns([ev(1, { time: at(0) }), ev(2, { time: at(5) }), ev(3, { time: at(30) })]);
    expect(turns.map((t) => t.steps.map((x) => x.id))).toEqual([[3], [1, 2]]);
  });
});

describe('turnState and summarizeSessions', () => {
  const now = Date.parse(at(1));
  it('says what a turn needs', () => {
    const [waitingApproval] = buildTurns([ev(1, { time: at(0), status: 'waiting_approval' })]);
    expect(turnState(waitingApproval!, now)).toBe('waiting');
    const [notice] = buildTurns([ev(1, { time: at(0), status: 'ok' }), ev(2, { time: at(0), kind: 'notice', status: 'ok' })]);
    expect(turnState(notice!, now)).toBe('waiting');
    const [running] = buildTurns([ev(1, { time: at(0) })]);
    expect(turnState(running!, now)).toBe('working');
    expect(turnState(running!, now + STALE_MS)).toBe('idle');
    const [quiet] = buildTurns([ev(1, { time: at(0), status: 'ok' })]);
    expect(turnState(quiet!, now)).toBe('working');
    expect(turnState(quiet!, now + IDLE_AFTER_MS)).toBe('idle');
    const [done] = buildTurns([ev(1, { session: 's', kind: 'reply', status: 'ok' })]);
    expect(turnState(done!, now)).toBe('done');
  });

  it('summarizes each group once, from its newest turn', () => {
    const turns = buildTurns([
      ev(1, { session: 'a', kind: 'prompt', input: 'old' }),
      ev(2, { session: 'a', kind: 'reply', status: 'ok' }),
      ev(3, { session: 'a', kind: 'prompt', input: 'new' }),
      ev(4, { session: 'a', tool: 'Read' }),
      ev(5, { session: 'a', tool: 'Edit' }),
    ]);
    const [a] = summarizeSessions(turns, now);
    expect(a).toMatchObject({ group: 'a', state: 'working', stepCount: 2 });
    expect(a!.turn.prompt?.input).toBe('new');
    expect(a!.current?.id).toBe(5);
  });

  it('leaves long-quiet groups out of the strip unless they wait for you', () => {
    const turns = buildTurns([ev(1, { agent: 'a', time: at(0), status: 'ok' }), ev(2, { agent: 'b', time: at(0), status: 'waiting_approval' })]);
    expect(summarizeSessions(turns, now + RECENT_MS).map((s) => s.agent)).toEqual(['b']);
  });

  it('splits agent labels', () => {
    expect(splitAgent('claude · my-app')).toEqual({ who: 'claude', project: 'my-app' });
    expect(splitAgent('panel')).toEqual({ who: 'panel' });
  });
});
