import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { EventStore } from './events.js';
import { agentName, ClaudeHooks, summarizeInput, summarizeResult } from './claudeHooks.js';

const pre = (id: string, extra: Record<string, unknown> = {}) => ({
  hook_event_name: 'PreToolUse',
  session_id: 's1',
  cwd: '/Users/me/work/my-app',
  tool_name: 'Bash',
  tool_input: { command: 'npm test', description: 'Run tests' },
  tool_use_id: id,
  ...extra,
});

describe('Claude Code hooks', () => {
  it('records a tool call as running, then finishes it with result and duration', () => {
    const events = new EventStore(':memory:');
    let t = 1_000;
    const hooks = new ClaudeHooks(events, () => t);
    hooks.handle(pre('a'));
    const [running] = events.list();
    expect(running).toMatchObject({ agent: 'claude · my-app', tool: 'Bash', input: 'npm test', status: 'running' });

    t = 3_500;
    hooks.handle({ ...pre('a'), hook_event_name: 'PostToolUse', tool_response: { stdout: '\n 12 passed\nmore', stderr: '' } });
    expect(events.list()).toHaveLength(1);
    expect(events.get(running!.id)).toMatchObject({ status: 'ok', result: '12 passed', durationMs: 2_500 });
  });

  it('marks failures as errors', () => {
    const events = new EventStore(':memory:');
    const hooks = new ClaudeHooks(events);
    hooks.handle(pre('b'));
    hooks.handle({ ...pre('b'), hook_event_name: 'PostToolUseFailure', error: 'exit code 1' });
    expect(events.list()[0]).toMatchObject({ status: 'error', error: 'exit code 1' });
  });

  it('logs a finished call even without its PreToolUse', () => {
    const events = new EventStore(':memory:');
    new ClaudeHooks(events).handle({ ...pre('c'), hook_event_name: 'PostToolUse', tool_response: 'done' });
    expect(events.list()[0]).toMatchObject({ tool: 'Bash', status: 'ok', result: 'done' });
  });

  it('closes calls left running when the session stops, and only that session', () => {
    const events = new EventStore(':memory:');
    const hooks = new ClaudeHooks(events);
    hooks.handle(pre('d'));
    hooks.handle(pre('e', { session_id: 's2' }));
    hooks.handle({ hook_event_name: 'Stop', session_id: 's1' });
    const [other, mine] = events.list();
    expect(mine).toMatchObject({ status: 'error' });
    expect(other).toMatchObject({ status: 'running' });
  });

  it('closes rows left running by an earlier run when it starts', () => {
    const events = new EventStore(':memory:');
    new ClaudeHooks(events).handle(pre('r'));
    events.add({ agent: 'demo', tool: 'other', input: '' });
    new ClaudeHooks(events);
    const [other, orphan] = events.list();
    expect(orphan).toMatchObject({ status: 'error' });
    expect(other).toMatchObject({ status: 'running' });
  });

  it("skips the panel's own MCP tools, which log themselves", () => {
    const events = new EventStore(':memory:');
    new ClaudeHooks(events).handle(pre('f', { tool_name: 'mcp__panel__show_card' }));
    expect(events.list()).toHaveLength(0);
  });

  it('summarizes inputs and results in one short line', () => {
    expect(summarizeInput({ file_path: '/a/b.ts', content: 'x' })).toBe('/a/b.ts');
    expect(summarizeInput({ foo: 1, bar: 'first\nline' })).toBe('first line');
    expect(summarizeInput({ command: 'x'.repeat(500) })).toHaveLength(200);
    expect(summarizeResult({ type: 'text', file: {} })).toBe('완료');
    expect(agentName('C:\\code\\proj\\')).toBe('claude · proj');
    expect(agentName(undefined)).toBe('claude');
  });
});

describe('POST /api/hooks/claude', () => {
  it('records the call and answers with an empty 200 (no decision)', async () => {
    const events = new EventStore(':memory:');
    const app = createApp({ events });
    const res = await app.request('/api/hooks/claude', { method: 'POST', body: JSON.stringify(pre('g')) });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
    expect(events.list()[0]).toMatchObject({ tool: 'Bash', status: 'running' });
  });

  it('needs the bearer token when one is set, and rejects bad JSON', async () => {
    const events = new EventStore(':memory:');
    const app = createApp({ events, mcpToken: 'tok' });
    const body = JSON.stringify(pre('h'));
    expect((await app.request('/api/hooks/claude', { method: 'POST', body })).status).toBe(401);
    const headers = { authorization: 'Bearer tok' };
    expect((await app.request('/api/hooks/claude', { method: 'POST', body: 'nope', headers })).status).toBe(400);
    expect((await app.request('/api/hooks/claude', { method: 'POST', body, headers })).status).toBe(200);
    expect(events.list()).toHaveLength(1);
  });
});
