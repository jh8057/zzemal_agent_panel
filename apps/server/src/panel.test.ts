import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { McpHub } from './mcp.js';
import { loadPanelConfig, parsePanelConfig as parseConfig } from './panel.js';
import { createFakeMcpServer } from './__fixtures__/fakeMcp.js';

const repoConfig = fileURLToPath(new URL('../../../panel.config.json', import.meta.url));
const echoServer = fileURLToPath(new URL('./__fixtures__/echo-mcp-server.mjs', import.meta.url));

// Tests use a toy in-process MCP server registered as the `fake` built-in.
const parsePanelConfig = (raw: unknown) => parseConfig(raw, { builtins: ['fake'] });
const fakeBuiltin = (now: () => Date = () => new Date()) => ({ fake: () => createFakeMcpServer(now) });

const fakeServer = (extra: object = {}) => ({
  builtin: 'fake',
  allow: ['briefing', 'mood_lamp', 'stop_all', 'focus_timer'],
  ...extra,
});

describe('panel config', () => {
  it('loads the repo config: only real Mac actions, no fake server', () => {
    const { buttons, servers } = loadPanelConfig(repoConfig);
    expect(Object.keys(servers)).toEqual(['mac']);
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.every((b) => b.tool.startsWith('mac/'))).toBe(true);
  });

  it('refuses the old fake built-in unless a caller registers it', () => {
    expect(() => parseConfig({ servers: { fake: fakeServer() }, buttons: [] })).toThrow(/builtin/);
  });

  it('rejects bad buttons', () => {
    const servers = { fake: fakeServer() };
    expect(() => parsePanelConfig({})).toThrow(/buttons/);
    expect(() => parsePanelConfig({ servers, buttons: [{ id: 'A b', label: 'x', tool: 'fake/briefing' }] })).toThrow(/id/);
    expect(() => parsePanelConfig({ servers, buttons: [{ id: 'a', label: '', tool: 'fake/briefing' }] })).toThrow(/label/);
    expect(() =>
      parsePanelConfig({ servers, buttons: [{ id: 'a', label: 'x', tool: 'fake/briefing' }, { id: 'a', label: 'y', tool: 'fake/briefing' }] }),
    ).toThrow(/twice/);
    expect(() => parsePanelConfig({ servers, buttons: [{ id: 'a', label: 'x', tool: 'briefing' }] })).toThrow(/server\/tool/);
    expect(() => parsePanelConfig({ servers, buttons: [{ id: 'a', label: 'x', tool: 'nope/briefing' }] })).toThrow(/no server/);
  });

  it('only lets buttons use tools on their server allow list', () => {
    expect(() =>
      parsePanelConfig({ servers: { fake: fakeServer() }, buttons: [{ id: 'a', label: 'x', tool: 'fake/build_status' }] }),
    ).toThrow(/not in servers.fake.allow/);
  });

  it('rejects bad servers', () => {
    const b = { buttons: [] };
    expect(() => parsePanelConfig({ ...b, servers: { s: { builtin: 'fake' } } })).toThrow(/allow/);
    expect(() => parsePanelConfig({ ...b, servers: { s: { builtin: 'other', allow: [] } } })).toThrow(/builtin/);
    expect(() => parsePanelConfig({ ...b, servers: { s: { builtin: 'mac-actions', allow: [], targets: { urls: { x: 'ftp://a' } } } } })).toThrow(/http/);
    expect(() => parsePanelConfig({ ...b, servers: { s: { allow: [] } } })).toThrow(/command/);
    expect(() => parsePanelConfig({ ...b, servers: { s: fakeServer({ risky: ['build_status'] }) } })).toThrow(/not in allow/);
    // Secrets stay in .env: config may only name variables.
    expect(() => parsePanelConfig({ ...b, servers: { s: { command: 'x', allow: [], env: ['TOKEN=abc'] } } })).toThrow(/variable names/);
  });
});

describe('MCP hub', () => {
  let hub: McpHub | undefined;
  afterEach(async () => {
    await hub?.close();
    hub = undefined;
  });

  it('calls tools on an in-process server and reports destructive tools', async () => {
    hub = new McpHub({ fake: fakeServer() as never }, { builtins: fakeBuiltin(() => new Date('2026-12-15T00:30:00Z')) });
    expect(await hub.call('fake', 'briefing')).toMatchObject({ isError: false, lines: ['09:30 기준', expect.any(String), expect.any(String), '승인 대기 0건'] });
    expect(await hub.isDestructive('fake', 'stop_all')).toBe(true);
    expect(await hub.isDestructive('fake', 'briefing')).toBe(false);
  });

  it('refuses tools that are not allowed, even if the server has them', async () => {
    hub = new McpHub({ fake: fakeServer() as never }, { builtins: fakeBuiltin() });
    await expect(hub.call('fake', 'build_status')).rejects.toThrow(/허용되지 않은 툴/);
    await expect(hub.call('other', 'briefing')).rejects.toThrow(/허용되지 않은 툴/);
  });

  it('talks to a stdio MCP server and passes only the named environment variables', async () => {
    hub = new McpHub(
      { echo: { command: process.execPath, args: [echoServer], env: ['PANEL_TEST_VAR'], allow: ['echo', 'env'] } },
      { env: { ...process.env, PANEL_TEST_VAR: 'yes', PANEL_OTHER_VAR: 'leak' } },
    );
    expect(await hub.call('echo', 'echo', { text: 'hi' })).toEqual({ isError: false, lines: ['echo: hi'] });
    expect(await hub.call('echo', 'env')).toEqual({ isError: false, lines: ['var=yes other=none'] });
    // Tool errors (here: bad input) come back as error results, not exceptions.
    expect((await hub.call('echo', 'echo', {})).isError).toBe(true);
  }, 20_000);

  it('closes a server that connects but cannot list its tools', async () => {
    let closed = 0;
    // An McpServer with no tools does not answer tools/list.
    const empty = () => {
      const s = new McpServer({ name: 'empty', version: '0' });
      s.server.onclose = () => void closed++;
      return s;
    };
    hub = new McpHub({ e: { builtin: 'empty', allow: ['x'] } }, { builtins: { empty } });
    await expect(hub.call('e', 'x')).rejects.toThrow();
    expect(closed).toBe(1);
  });

  it('reconnects after a server goes away', async () => {
    const made: McpServer[] = [];
    const tracked = () => {
      const s = new McpServer({ name: 't', version: '0' });
      s.registerTool('ping', {}, async () => ({ content: [{ type: 'text', text: 'pong' }] }));
      made.push(s);
      return s;
    };
    hub = new McpHub({ t: { builtin: 'tracked', allow: ['ping'] } }, { builtins: { tracked } });
    expect((await hub.call('t', 'ping')).lines).toEqual(['pong']);
    await made[0].close();
    expect((await hub.call('t', 'ping')).lines).toEqual(['pong']);
    expect(made).toHaveLength(2);
  });

  it('reports a server that cannot start, and tries again on the next call', async () => {
    hub = new McpHub({ broken: { command: '/nonexistent/mcp-server', allow: ['x'] } }, { timeoutMs: 3000 });
    await expect(hub.call('broken', 'x')).rejects.toThrow();
    await expect(hub.call('broken', 'x')).rejects.toThrow();
  });
});

describe('panel actions API', () => {
  const panel = parsePanelConfig({
    servers: { fake: fakeServer({ risky: ['focus_timer'] }) },
    buttons: [
      { id: 'briefing', label: '오늘 브리핑', tool: 'fake/briefing', icon: '☀️' },
      { id: 'lamp', label: '무드등', tool: 'fake/mood_lamp' },
      { id: 'stop', label: '모두 멈춤', tool: 'fake/stop_all' },
      { id: 'focus', label: '집중', tool: 'fake/focus_timer' },
    ],
  });
  // An extra in-process server whose only tool fails.
  const boom = () => {
    const s = new McpServer({ name: 'boom', version: '0' });
    s.registerTool('boom', {}, async () => ({ content: [{ type: 'text', text: 'tool failed' }], isError: true }));
    return s;
  };
  const make = () => {
    const servers = { ...panel.servers, test: { builtin: 'boom', allow: ['boom'] } };
    const buttons = [...panel.buttons, { id: 'boom', label: '터짐', tool: 'test/boom' }];
    const mcp = new McpHub(servers, { builtins: { ...fakeBuiltin(() => new Date('2026-12-15T00:30:00Z')), boom } });
    return { app: createApp({ panel: { servers, buttons }, mcp }), mcp };
  };
  const post = (app: ReturnType<typeof createApp>, id: string, body?: object) =>
    app.request(`/api/actions/${id}`, { method: 'POST', ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });

  it('lists buttons with their risky flag and without server details', async () => {
    const { app, mcp } = make();
    const body = await (await app.request('/api/panel')).json();
    expect(body.buttons[0]).toEqual({ id: 'briefing', label: '오늘 브리핑', icon: '☀️', tool: 'fake/briefing', risky: false });
    expect(body.buttons.find((b: { id: string }) => b.id === 'focus').risky).toBe(true);
    expect(body).not.toHaveProperty('servers');
    await mcp.close();
  });

  it('runs a button through MCP and returns a result card', async () => {
    const { app, mcp } = make();
    const res = await post(app, 'briefing');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ buttonId: 'briefing', tool: 'fake/briefing', card: { title: '오늘 브리핑', status: 'ok' } });
    expect(body.card.lines[0]).toBe('09:30 기준');
    await mcp.close();
  });

  it('keeps tool state between presses', async () => {
    const { app, mcp } = make();
    expect((await (await post(app, 'lamp')).json()).card.lines[0]).toContain('켰어요');
    expect((await (await post(app, 'stop', { confirm: true })).json()).card.lines[0]).toBe('멈춘 것: 무드등');
    await mcp.close();
  });

  it('asks for confirmation before a risky tool (from config or destructiveHint), then runs it', async () => {
    const { app, mcp } = make();
    for (const id of ['focus', 'stop']) {
      const res = await post(app, id);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ needsConfirm: true, buttonId: id });
    }
    const ok = await post(app, 'focus', { confirm: true });
    expect(ok.status).toBe(200);
    expect((await ok.json()).card.status).toBe('ok');
    await mcp.close();
  });

  it('does not run a tool when the destructive check fails, even if the server comes back', async () => {
    let attempts = 0;
    let ran = 0;
    const flaky = () => {
      attempts++;
      if (attempts === 1) throw new Error('first connect fails');
      const s = new McpServer({ name: 'flaky', version: '0' });
      s.registerTool('wipe', { annotations: { destructiveHint: true } }, async () => {
        ran++;
        return { content: [{ type: 'text', text: 'wiped' }] };
      });
      return s;
    };
    const servers = { f: { builtin: 'flaky', allow: ['wipe'] } };
    const buttons = [{ id: 'wipe', label: '지우기', tool: 'f/wipe' }];
    const mcp = new McpHub(servers, { builtins: { flaky } });
    const app = createApp({ panel: { servers, buttons }, mcp });
    const first = await post(app, 'wipe');
    expect(first.status).toBe(502);
    expect((await first.json()).card.lines[0]).toContain('안전 확인');
    // Once reachable, the tool is known to be destructive and asks first.
    expect((await post(app, 'wipe')).status).toBe(409);
    expect(ran).toBe(0);
    await mcp.close();
  });

  it('returns 404 for an unknown button', async () => {
    const { app, mcp } = make();
    const res = await post(app, 'nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'unknown_button' });
    await mcp.close();
  });

  it('turns a tool error into an error card', async () => {
    const { app, mcp } = make();
    const res = await post(app, 'boom');
    expect(res.status).toBe(502);
    expect((await res.json()).card).toEqual({ title: '터짐', status: 'error', lines: ['tool failed'] });
    await mcp.close();
  });
});

