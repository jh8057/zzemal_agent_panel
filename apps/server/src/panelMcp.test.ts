import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { Approvals } from './approvals.js';
import { createApp } from './app.js';
import { EventStore } from './events.js';

type App = ReturnType<typeof createApp>;

/** An MCP client (like an agent) that reaches the app's /mcp endpoint without a network. */
async function agentFor(app: App, token?: string) {
  const transport = new StreamableHTTPClientTransport(new URL('http://panel.test/mcp'), {
    fetch: (url, init) => Promise.resolve(app.fetch(new Request(url, init))),
    ...(token ? { requestInit: { headers: { authorization: `Bearer ${token}` } } } : {}),
  });
  const client = new Client({ name: 'test-agent', version: '0' });
  await client.connect(transport);
  return client;
}

const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
  if (!check()) throw new Error('timed out');
};

describe('panel MCP server', () => {
  const clients: Client[] = [];
  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
  });

  it('lists the card, approval and study tools', async () => {
    const client = await agentFor(createApp());
    clients.push(client);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'request_approval',
      'session_end',
      'session_list',
      'session_start',
      'show_card',
      'study_break',
      'study_goal',
      'study_history',
      'study_pause',
      'study_report',
      'study_start',
      'study_status',
      'study_stop', 'study_tag',
      'work_log',
    ]);
  });

  it('show_card logs the card in activity', async () => {
    const events = new EventStore(':memory:');
    const client = await agentFor(createApp({ events }));
    clients.push(client);
    const res = await client.callTool({ name: 'show_card', arguments: { title: '빌드 끝', lines: ['24개 통과'], agent: 'builder' } });
    expect(res.isError).toBeFalsy();
    expect(events.list()[0]).toMatchObject({ agent: 'builder', tool: 'show_card', input: '빌드 끝', status: 'ok', result: '24개 통과' });
  });

  it('show_card reaches the iPad over the live stream', async () => {
    const app = createApp();
    const controller = new AbortController();
    const reader = (await app.request('/api/events/stream', { signal: controller.signal })).body!.getReader();
    const client = await agentFor(app);
    clients.push(client);
    await client.callTool({ name: 'show_card', arguments: { title: '점심', lines: ['12:30'], level: 'warn' } });
    let text = '';
    const decoder = new TextDecoder();
    while (!text.includes('event: card')) text += decoder.decode((await reader.read()).value, { stream: true });
    while (!text.slice(text.indexOf('event: card')).includes('\n\n')) text += decoder.decode((await reader.read()).value, { stream: true });
    const data = JSON.parse(text.slice(text.indexOf('event: card')).split('\n')[1].replace(/^data: /, ''));
    expect(data).toMatchObject({ id: 1, title: '점심', lines: ['12:30'], level: 'warn', agent: 'agent' });
    await reader.cancel();
    controller.abort();
  });

  it('request_approval waits for the iPad and returns its decision', async () => {
    const events = new EventStore(':memory:');
    const app = createApp({ events });
    const client = await agentFor(app);
    clients.push(client);

    const call = client.callTool({ name: 'request_approval', arguments: { title: 'git push', detail: 'main', agent: 'builder' } });
    await waitFor(() => events.list()[0]?.status === 'waiting_approval');
    const waiting = events.list()[0];
    expect(waiting).toMatchObject({ agent: 'builder', tool: 'request_approval', input: 'git push — main' });

    const res = await app.request(`/api/approvals/${waiting.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'allow' }),
    });
    expect(res.status).toBe(200);
    const result = await call;
    expect(result.structuredContent).toEqual({ decision: 'allow', reason: 'ipad' });
    expect(events.get(waiting.id)).toMatchObject({ status: 'ok', result: '허용됨' });

    // A second decision on the same request is refused.
    const again = await app.request(`/api/approvals/${waiting.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'reject' }),
    });
    expect(again.status).toBe(404);
  });

  it('keeps the whole request text for the largest allowed approval', async () => {
    const events = new EventStore(':memory:');
    const client = await agentFor(createApp({ events }));
    clients.push(client);
    const title = 't'.repeat(200);
    const detail = 'd'.repeat(999) + '끝';
    void client.callTool({ name: 'request_approval', arguments: { title, detail, timeout_seconds: 5 } }).catch(() => {});
    await waitFor(() => events.list()[0]?.status === 'waiting_approval');
    expect(events.list()[0].input).toBe(`${title} — ${detail}`);
  });

  it('treats a timeout as a reject', async () => {
    const events = new EventStore(':memory:');
    const client = await agentFor(createApp({ events }));
    clients.push(client);
    const result = await client.callTool({ name: 'request_approval', arguments: { title: 'rm build', timeout_seconds: 5 } }, undefined, {
      timeout: 10_000,
    });
    expect(result.structuredContent).toEqual({ decision: 'reject', reason: 'timeout' });
    expect(events.list()[0]).toMatchObject({ status: 'error', error: '시간 초과로 거부' });
  }, 15_000);

  it('requires the token when one is set', async () => {
    const app = createApp({ mcpToken: 'test-token' });
    await expect(agentFor(app)).rejects.toThrow();
    const client = await agentFor(app, 'test-token');
    clients.push(client);
    expect((await client.listTools()).tools).toHaveLength(15);
  });
});

describe('approvals', () => {
  it('rejects bad decisions and unknown ids', async () => {
    const app = createApp();
    const post = (id: string, body: unknown) =>
      app.request(`/api/approvals/${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    expect((await post('1', { decision: 'maybe' })).status).toBe(400);
    expect((await post('99', { decision: 'allow' })).status).toBe(404);
  });

  it('lets the iPad decide fake approval requests too', () => {
    const events = new EventStore(':memory:');
    const approvals = new Approvals(events);
    const e = events.add({ agent: 'home-agent', tool: 'lamp.set_color', input: 'x', status: 'waiting_approval' });
    expect(approvals.decide(e.id, 'reject')).toMatchObject({ status: 'error', error: '거부됨' });
  });

  it('cancels when the agent goes away', async () => {
    const events = new EventStore(':memory:');
    const approvals = new Approvals(events);
    const abort = new AbortController();
    const pending = approvals.request({ agent: 'a', title: 't' }, { timeoutMs: 60_000, signal: abort.signal });
    abort.abort();
    expect(await pending).toEqual({ decision: 'reject', reason: 'cancelled' });
    expect(events.list()[0]).toMatchObject({ status: 'error', error: '요청이 취소됨' });
  });
});
