import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { EventStore } from './events.js';
import {
  agentName,
  allowedTranscript,
  ClaudeHooks,
  classifyFailure,
  describeStep,
  lastAssistantText,
  patchFiles,
  STALE_MS,
  summarizeInput,
  summarizeResult,
} from './claudeHooks.js';

const pre = (id: string, extra: Record<string, unknown> = {}) => ({
  hook_event_name: 'PreToolUse',
  session_id: 's1',
  cwd: '/Users/me/work/my-app',
  tool_name: 'Bash',
  tool_input: { command: 'npm test', description: 'Run tests' },
  tool_use_id: id,
  ...extra,
});

describe('Claude Code hooks', async () => {
  it('records a tool call as running, then finishes it with result and duration', async () => {
    const events = new EventStore(':memory:');
    let t = 1_000;
    const hooks = new ClaudeHooks(events, () => t);
    await hooks.handle(pre('a'));
    const [running] = events.list();
    expect(running).toMatchObject({ agent: 'claude · my-app', tool: 'Bash', input: 'Run tests', detail: 'npm test', session: 's1', status: 'running' });

    t = 3_500;
    await hooks.handle({ ...pre('a'), hook_event_name: 'PostToolUse', tool_response: { stdout: '\n 12 passed\nmore', stderr: '' } });
    expect(events.list()).toHaveLength(1);
    expect(events.get(running!.id)).toMatchObject({ status: 'ok', result: '12 passed', durationMs: 2_500 });
  });

  it('marks failures as errors', async () => {
    const events = new EventStore(':memory:');
    const hooks = new ClaudeHooks(events);
    await hooks.handle(pre('b'));
    await hooks.handle({ ...pre('b'), hook_event_name: 'PostToolUseFailure', error: 'Permission denied' });
    expect(events.list()[0]).toMatchObject({ status: 'error', error: 'Permission denied' });
  });

  it('logs a finished call even without its PreToolUse', async () => {
    const events = new EventStore(':memory:');
    await new ClaudeHooks(events).handle({ ...pre('c'), hook_event_name: 'PostToolUse', tool_response: 'done' });
    expect(events.list()[0]).toMatchObject({ tool: 'Bash', status: 'ok', result: 'done' });
  });

  it('closes calls left running when the session stops, and only that session', async () => {
    const events = new EventStore(':memory:');
    const hooks = new ClaudeHooks(events);
    await hooks.handle(pre('d'));
    await hooks.handle(pre('e', { session_id: 's2' }));
    await hooks.handle({ hook_event_name: 'Stop', session_id: 's1' });
    const [reply, other, mine] = events.list();
    expect(reply).toMatchObject({ kind: 'reply', session: 's1' });
    expect(mine).toMatchObject({ status: 'error' });
    expect(other).toMatchObject({ status: 'running' });
  });

  it('closes rows left running by an earlier run when it starts', async () => {
    const events = new EventStore(':memory:');
    await new ClaudeHooks(events).handle(pre('r'));
    events.add({ agent: 'demo', tool: 'other', input: '' });
    new ClaudeHooks(events);
    const [other, orphan] = events.list();
    expect(orphan).toMatchObject({ status: 'error' });
    expect(other).toMatchObject({ status: 'running' });
  });

  it("skips the panel's own MCP tools, which log themselves", async () => {
    const events = new EventStore(':memory:');
    await new ClaudeHooks(events).handle(pre('f', { tool_name: 'mcp__panel__show_card' }));
    expect(events.list()).toHaveLength(0);
  });

  it('summarizes inputs and results in one short line', async () => {
    expect(summarizeInput({ file_path: '/a/b.ts', content: 'x' })).toBe('/a/b.ts');
    expect(summarizeInput({ foo: 1, bar: 'first\nline' })).toBe('first line');
    expect(summarizeInput({ command: 'x'.repeat(500) })).toHaveLength(200);
    expect(summarizeResult({ type: 'text', file: {} })).toBe('완료');
    expect(agentName('C:\\code\\proj\\')).toBe('claude · proj');
    expect(agentName(undefined)).toBe('claude');
  });
});

describe('Claude Code conversations', () => {
  it('logs the request, a non-zero exit as a warning, and the answer', async () => {
    const events = new EventStore(':memory:');
    const hooks = new ClaudeHooks(events, Date.now, async () => 'from transcript');
    await hooks.handle({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd: '/w/app', prompt: '  테스트 돌려줘  ' });
    await hooks.handle(pre('x', { cwd: '/w/app' }));
    await hooks.handle({ ...pre('x', { cwd: '/w/app' }), hook_event_name: 'PostToolUseFailure', error: 'Exit code 1\n\n3 failed' });
    await hooks.handle({ hook_event_name: 'Stop', session_id: 's1', cwd: '/w/app', transcript_path: '/t.jsonl' });
    const [reply, step, prompt] = events.list();
    expect(prompt).toMatchObject({ kind: 'prompt', session: 's1', agent: 'claude · app', input: '테스트 돌려줘' });
    expect(step).toMatchObject({ kind: 'tool', status: 'warn', result: '종료 코드 1 · 3 failed' });
    expect(reply).toMatchObject({ kind: 'reply', session: 's1', input: 'from transcript' });
  });

  it('prefers the answer sent with Stop, and says the turn ended when there is none', async () => {
    const events = new EventStore(':memory:');
    const hooks = new ClaudeHooks(events, Date.now, async () => undefined);
    await hooks.handle({ hook_event_name: 'Stop', session_id: 's1', last_assistant_message: '다 했어요' });
    await hooks.handle({ hook_event_name: 'Stop', session_id: 's2' });
    expect(events.list().map((e) => e.input)).toEqual(['작업을 마쳤어요', '다 했어요']);
  });

  it('logs notifications as notices', async () => {
    const events = new EventStore(':memory:');
    await new ClaudeHooks(events).handle({ hook_event_name: 'Notification', session_id: 's1', message: 'Claude needs your permission' });
    expect(events.list()[0]).toMatchObject({ kind: 'notice', input: 'Claude needs your permission', session: 's1' });
  });

  it('closes steps that stayed running too long, tracked or not', async () => {
    const events = new EventStore(':memory:');
    let t = Date.now();
    const hooks = new ClaudeHooks(events, () => t);
    await hooks.handle(pre('slow'));
    const untracked = events.add({ agent: 'claude · test', tool: 'Test', input: 'hello', time: new Date(t - STALE_MS - 1).toISOString() });
    hooks.sweep();
    expect(events.get(untracked.id)).toMatchObject({ status: 'error' });
    expect(events.list()[1]).toMatchObject({ status: 'running' });
    t += STALE_MS + 1;
    hooks.sweep();
    expect(events.list().every((e) => e.status === 'error')).toBe(true);
  });

  it('describes steps in plain language', () => {
    expect(describeStep('Read', { file_path: '/a/b/App.tsx' })).toBe('App.tsx 읽기');
    expect(describeStep('Grep', { pattern: 'hooks/claude' })).toBe('"hooks/claude" 찾기');
    expect(describeStep('Bash', { command: 'ls' })).toBeUndefined();
    expect(classifyFailure('Exit code 2')).toEqual({ status: 'warn', text: '종료 코드 2' });
    expect(classifyFailure(undefined)).toEqual({ status: 'error', text: '실패' });
  });

  it('reads the last main-thread answer from a transcript, and only under ~/.claude', () => {
    const lines = [
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'first' }] } }),
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'final' }, { type: 'tool_use' }] } }),
      JSON.stringify({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'subagent' }] } }),
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: '' }] } }),
      JSON.stringify({ type: 'user', message: { content: 'hi' } }),
    ];
    expect(lastAssistantText('{"broken"\n' + lines.join('\n'))).toBe('final');
    expect(allowedTranscript('/home/me/.claude/projects/x/s.jsonl', '/home/me')).toBe(true);
    expect(allowedTranscript('/home/me/.claude/../secret.jsonl', '/home/me')).toBe(false);
    expect(allowedTranscript('/home/me/.claude/settings.json', '/home/me')).toBe(false);
  });
});

describe('POST /api/hooks/claude', async () => {
  it('records the call and answers with an empty 200 (no decision)', async () => {
    const events = new EventStore(':memory:');
    const app = createApp({ events, sweepMs: 0 });
    const res = await app.request('/api/hooks/claude', { method: 'POST', body: JSON.stringify(pre('g')) });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
    expect(events.list()[0]).toMatchObject({ tool: 'Bash', status: 'running' });
  });

  it('needs the bearer token when one is set, and rejects bad JSON', async () => {
    const events = new EventStore(':memory:');
    const app = createApp({ events, mcpToken: 'tok', sweepMs: 0 });
    const body = JSON.stringify(pre('h'));
    expect((await app.request('/api/hooks/claude', { method: 'POST', body })).status).toBe(401);
    const headers = { authorization: 'Bearer tok' };
    expect((await app.request('/api/hooks/claude', { method: 'POST', body: 'nope', headers })).status).toBe(400);
    expect((await app.request('/api/hooks/claude', { method: 'POST', body, headers })).status).toBe(200);
    expect(events.list()).toHaveLength(1);
  });
});

describe('Codex hooks', () => {
  const patch = '*** Begin Patch\n*** Update File: apps/web/src/App.tsx\n@@\n-a\n+b\n*** Add File: docs/new.md\n+hi\n*** End Patch\n';

  it('labels rows codex, names patched files, and logs approvals and answers', async () => {
    const events = new EventStore(':memory:');
    const hooks = new ClaudeHooks(events, () => 0, async () => undefined, 'codex');
    const cwd = '/Users/me/work/my-app';
    await hooks.handle({ hook_event_name: 'UserPromptSubmit', session_id: 'c1', cwd, prompt: '버튼 고쳐줘' });
    await hooks.handle({ hook_event_name: 'PreToolUse', session_id: 'c1', cwd, tool_name: 'apply_patch', tool_use_id: 'p1', tool_input: { command: patch } });
    await hooks.handle({ hook_event_name: 'PostToolUse', session_id: 'c1', cwd, tool_name: 'apply_patch', tool_use_id: 'p1', tool_input: { command: patch }, tool_response: 'Success' });
    await hooks.handle({ hook_event_name: 'PermissionRequest', session_id: 'c1', cwd, tool_name: 'Bash', tool_input: { command: 'npm install' } });
    await hooks.handle({ hook_event_name: 'Stop', session_id: 'c1', cwd, last_assistant_message: '고쳤어요' });
    const rows = events.list().reverse();
    expect(rows.every((r) => r.agent === 'codex · my-app')).toBe(true);
    expect(rows.map((r) => [r.kind ?? 'tool', r.input, r.status])).toEqual([
      ['prompt', '버튼 고쳐줘', 'ok'],
      ['tool', 'App.tsx 외 1개 고치기', 'ok'],
      ['notice', '승인을 기다려요: npm install', 'ok'],
      ['reply', '고쳤어요', 'ok'],
    ]);
    expect(rows[1]!.detail).toBe('apps/web/src/App.tsx, docs/new.md');
  });

  it('reads patches and argument lists', () => {
    expect(patchFiles(patch)).toEqual(['apps/web/src/App.tsx', 'docs/new.md']);
    expect(patchFiles('*** Update File: x')).toEqual([]);
    expect(describeStep('apply_patch', { command: '*** Begin Patch\n*** Update File: a/b.ts\n*** End Patch' })).toBe('b.ts 고치기');
    expect(summarizeInput({ command: ['git', 'status'] })).toBe('git status');
    expect(agentName('/x/my-app', 'codex')).toBe('codex · my-app');
  });

  it('closes only its own rows left running by an earlier run', () => {
    const events = new EventStore(':memory:');
    const claude = events.add({ agent: 'claude · a', tool: 'Bash', input: 'x' });
    const codex = events.add({ agent: 'codex · a', tool: 'Bash', input: 'y' });
    new ClaudeHooks(events, () => 0, async () => undefined, 'codex');
    const byId = new Map(events.list().map((e) => [e.id, e.status]));
    expect(byId.get(codex.id)).toBe('error');
    expect(byId.get(claude.id)).toBe('running');
  });
});

describe('POST /api/hooks/codex', () => {
  it('needs the token like the Claude route, and labels rows codex', async () => {
    const events = new EventStore(':memory:');
    const app = createApp({ events, mcpToken: 'tok', sweepMs: 0 });
    const body = JSON.stringify(pre('k'));
    expect((await app.request('/api/hooks/codex', { method: 'POST', body })).status).toBe(401);
    const res = await app.request('/api/hooks/codex', { method: 'POST', body, headers: { authorization: 'Bearer tok' } });
    expect(res.status).toBe(200);
    expect(events.list()[0]).toMatchObject({ agent: 'codex · my-app', status: 'running' });
  });
});
