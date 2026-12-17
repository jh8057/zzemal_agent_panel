import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import {
  chooseMacExecutor,
  FakeMacExecutor,
  MAC_CALL_TIMEOUT_MS,
  macCommand,
  parseMacTargets,
  RealMacExecutor,
  SHORTCUT_TIMEOUT_MS,
  type RunFile,
} from './macActions.js';
import { McpHub } from './mcp.js';
import { loadPanelConfig, parsePanelConfig } from './panel.js';
import { fileURLToPath } from 'node:url';

const targets = {
  urls: { music: 'https://music.youtube.com' },
  apps: { code: 'Visual Studio Code' },
  shortcuts: { focus: '집중 모드 켜기' },
};
const servers = { mac: { builtin: 'mac-actions', allow: ['open_url', 'open_app', 'run_shortcut'], targets } };

describe('mac-actions config', () => {
  it('accepts named urls, apps and shortcuts', () => {
    expect(parseMacTargets(targets, 't')).toEqual(targets);
    expect(parseMacTargets(undefined, 't')).toEqual({});
  });

  it('rejects anything else', () => {
    expect(() => parseMacTargets({ scripts: { x: 'rm -rf /' } }, 't')).toThrow(/only urls, apps and shortcuts/);
    expect(() => parseMacTargets({ urls: { x: 'file:///etc/passwd' } }, 't')).toThrow(/http/);
    expect(() => parseMacTargets({ urls: { x: 'javascript:alert(1)' } }, 't')).toThrow(/http/);
    expect(() => parseMacTargets({ apps: { 'bad name': 'Notes' } }, 't')).toThrow(/names/);
    expect(() => parseMacTargets({ apps: { x: '' } }, 't')).toThrow(/non-empty/);
    expect(() => parseMacTargets({ shortcuts: { x: 'a\nb' } }, 't')).toThrow(/control/);
    expect(() => parseMacTargets({ apps: { x: '--args' } }, 't')).toThrow(/"-"/);
  });

  it('loads the repo config: every button names a configured Mac target', () => {
    const config = loadPanelConfig(fileURLToPath(new URL('../../../panel.config.json', import.meta.url)));
    const mac = config.servers.mac as { targets: Record<string, Record<string, string>> };
    const list = { open_url: 'urls', open_app: 'apps', run_shortcut: 'shortcuts' } as const;
    for (const b of config.buttons) {
      const tool = b.tool.slice('mac/'.length) as keyof typeof list;
      expect(Object.keys(mac.targets[list[tool]] ?? {})).toContain(b.args?.name);
    }
  });
});

describe('mac-actions server', () => {
  it('runs only configured names, through the executor', async () => {
    const executor = new FakeMacExecutor();
    const hub = new McpHub(parsePanelConfig({ servers, buttons: [] }).servers, { macExecutor: executor });
    expect(await hub.call('mac', 'open_url', { name: 'music' })).toEqual({
      isError: false,
      lines: ['https://music.youtube.com 열었어요 (가짜: Mac에서는 아무 일도 일어나지 않아요)'],
    });
    await hub.call('mac', 'open_app', { name: 'code' });
    await hub.call('mac', 'run_shortcut', { name: 'focus' });
    expect(executor.history).toEqual([
      { kind: 'open_url', target: 'music', value: 'https://music.youtube.com' },
      { kind: 'open_app', target: 'code', value: 'Visual Studio Code' },
      { kind: 'run_shortcut', target: 'focus', value: '집중 모드 켜기' },
    ]);

    // A raw URL, an unknown name or a name from another list never reaches the executor.
    for (const [tool, name] of [['open_url', 'https://evil.example'], ['open_app', 'Terminal'], ['open_url', 'code'], ['open_url', '__proto__']]) {
      const res = await hub.call('mac', tool, { name });
      expect(res.isError).toBe(true);
      expect(res.lines[0]).toContain('설정에 없는 이름');
    }
    expect(executor.history).toHaveLength(3);
    await hub.close();
  });

  it('is reachable from a panel button and logged in activity', async () => {
    const executor = new FakeMacExecutor();
    const panel = parsePanelConfig({
      servers,
      buttons: [{ id: 'music', label: '음악', tool: 'mac/open_url', args: { name: 'music' } }],
    });
    const mcp = new McpHub(panel.servers, { macExecutor: executor });
    const app = createApp({ panel, mcp });
    const res = await app.request('/api/actions/music', { method: 'POST' });
    expect(res.status).toBe(200);
    expect((await res.json()).card).toMatchObject({ title: '음악', status: 'ok' });
    expect(executor.history).toEqual([{ kind: 'open_url', target: 'music', value: 'https://music.youtube.com' }]);
    const events = (await (await app.request('/api/events')).json()).events;
    expect(events[0]).toMatchObject({ agent: 'panel', tool: 'mac/open_url', status: 'ok' });
    await mcp.close();
  });
});

describe('real Mac executor', () => {
  it('runs fixed programs with the value as one argument, no shell', () => {
    expect(macCommand({ kind: 'open_url', target: 'm', value: 'https://music.youtube.com' })).toEqual({ file: '/usr/bin/open', args: ['https://music.youtube.com'] });
    expect(macCommand({ kind: 'open_app', target: 'c', value: 'Visual Studio Code' })).toEqual({ file: '/usr/bin/open', args: ['-a', 'Visual Studio Code'] });
    expect(macCommand({ kind: 'run_shortcut', target: 'f', value: '집중 모드 켜기; rm -rf ~' })).toEqual({
      file: '/usr/bin/shortcuts',
      args: ['run', '집중 모드 켜기; rm -rf ~'],
    });
  });

  it('reports success and failure as tool results', async () => {
    const calls: [string, string[], number][] = [];
    let fail = false;
    const run: RunFile = async (file, args, timeoutMs) => {
      calls.push([file, args, timeoutMs]);
      if (fail) throw new Error('Unable to find application named Nope');
    };
    const hub = new McpHub(parsePanelConfig({ servers, buttons: [] }).servers, { macExecutor: new RealMacExecutor(run) });
    expect(await hub.call('mac', 'open_app', { name: 'code' })).toEqual({ isError: false, lines: ['Visual Studio Code 실행했어요'] });
    await hub.call('mac', 'run_shortcut', { name: 'focus' });
    expect(calls).toEqual([
      ['/usr/bin/open', ['-a', 'Visual Studio Code'], 10_000],
      ['/usr/bin/shortcuts', ['run', '집중 모드 켜기'], 60_000],
    ]);
    fail = true;
    const res = await hub.call('mac', 'open_app', { name: 'code' });
    expect(res.isError).toBe(true);
    expect(res.lines[0]).toContain('Unable to find application');
    await hub.close();
  });

  it('lets a slow Shortcut finish instead of timing out in the hub', async () => {
    const run: RunFile = (_file, _args, timeoutMs) => new Promise((r) => setTimeout(r, Math.min(timeoutMs, 300)));
    const hub = new McpHub(parsePanelConfig({ servers, buttons: [] }).servers, {
      macExecutor: new RealMacExecutor(run),
      timeoutMs: 100,
      callTimeoutMs: 2000,
    });
    expect((await hub.call('mac', 'run_shortcut', { name: 'focus' })).isError).toBe(false);
    await hub.close();
    expect(MAC_CALL_TIMEOUT_MS).toBeGreaterThan(SHORTCUT_TIMEOUT_MS);
  });

  it('is real only on macOS, with pairing on, outside demo mode', () => {
    const base = { platform: 'darwin', demo: false, paired: true };
    expect(chooseMacExecutor(base)).toBeInstanceOf(RealMacExecutor);
    expect(chooseMacExecutor({ ...base, platform: 'linux' })).toBeInstanceOf(FakeMacExecutor);
    expect(chooseMacExecutor({ ...base, paired: false })).toBeInstanceOf(FakeMacExecutor);
    expect(chooseMacExecutor({ ...base, demo: true })).toBeInstanceOf(FakeMacExecutor);
    expect(chooseMacExecutor({ ...base, setting: 'fake' })).toBeInstanceOf(FakeMacExecutor);
  });

  it('says on the card why a fake executor did nothing', async () => {
    const text = await chooseMacExecutor({ platform: 'darwin', demo: false, paired: false }).run({ kind: 'open_app', target: 'n', value: 'Notes' });
    expect(text).toContain('PANEL_PAIRING_CODE');
  });
});
