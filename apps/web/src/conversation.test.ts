import { describe, expect, it } from 'vitest';
import { buildTurns, digest, elapsed, IDLE_AFTER_MS, RECENT_MS, splitAgent, STALE_MS, stepRaw, stepTitle, summarizeSessions, turnState, workKind } from './conversation';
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

describe('turn summary', () => {
  it('counts work by kind, lists edited files once, and keeps only real failures as problems', () => {
    const [t] = buildTurns([
      ev(1, { session: 's', kind: 'prompt', input: 'go', time: at(0) }),
      ev(2, { session: 's', tool: 'Read', input: 'a.ts 읽기', detail: '/x/a.ts', status: 'ok', time: at(0) }),
      ev(3, { session: 's', tool: 'Edit', input: 'a.ts 고치기', detail: '/x/a.ts', status: 'ok', time: at(1) }),
      ev(4, { session: 's', tool: 'Edit', input: '/legacy/b.ts', status: 'ok', time: at(1) }),
      ev(5, { session: 's', tool: 'Edit', input: 'a.ts 고치기', detail: '/x/a.ts', status: 'ok', time: at(1) }),
      ev(6, { session: 's', tool: 'Bash', input: 'Run tests', detail: 'npm test', status: 'warn', time: at(2) }),
      ev(7, { session: 's', tool: 'Bash', input: 'rm -rf x', status: 'error', error: 'denied', time: at(2) }),
      ev(8, { session: 's', kind: 'reply', input: 'done', status: 'ok', time: at(3) }),
    ]);
    const d = digest(t!, Date.parse(at(10)));
    expect(d.files).toEqual(['a.ts', 'b.ts']);
    expect(d.counts).toEqual([
      { kind: 'edit', n: 3 },
      { kind: 'command', n: 2 },
      { kind: 'explore', n: 1 },
    ]);
    expect(d.problems.map((p) => p.id)).toEqual([7]);
    expect(elapsed(d.elapsedMs)).toBe('3분');
  });

  it('turns old raw rows into words and keeps the raw text aside', () => {
    expect(stepTitle(ev(1, { tool: 'Bash', input: 'cd ~/x && npm test' }))).toBe('명령 실행');
    expect(stepRaw(ev(1, { tool: 'Bash', input: 'cd ~/x && npm test' }))).toBe('cd ~/x && npm test');
    expect(stepTitle(ev(1, { tool: 'Read', input: '/a/b/App.tsx' }))).toBe('App.tsx 읽기');
    expect(stepTitle(ev(1, { tool: 'Bash', input: 'Run tests', detail: 'npm test' }))).toBe('Run tests');
    expect(elapsed(75_000)).toBe('1분 15초');
  });
});

describe('Codex tools', () => {
  it('counts apply_patch as an edit and spawn_agent as a subtask', () => {
    expect(workKind('apply_patch')).toBe('edit');
    expect(workKind('spawn_agent')).toBe('agent');
  });
});
