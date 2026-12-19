import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeInputReceiver } from './trackpad.js';
import { chooseInputReceiver, HELPER_SOURCE, MacInputReceiver, type StartHelper } from './trackpadMac.js';

const fixture = fileURLToPath(new URL('./__fixtures__/fake-trackpad-helper.mjs', import.meta.url));
const startFixture =
  (env: Record<string, string> = {}): StartHelper =>
  async () =>
    spawn(process.execPath, [fixture], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...env } });

const until = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('MacInputReceiver', () => {
  let r: MacInputReceiver | undefined;
  afterEach(() => r?.close());

  it('starts the helper on first input, forwards input and reads the pointer back', async () => {
    r = new MacInputReceiver(startFixture(), 0);
    expect(r.status()).toMatchObject({ real: true, note: expect.stringContaining('준비') });
    r.handle({ t: 'move', dx: 5, dy: 5 }); // dropped: the helper is not running yet
    await r.ensure();
    await until(() => r!.pointer().x === 100);
    expect(r.status()).toEqual({ real: true });
    r.handle({ t: 'move', dx: 10, dy: -20 });
    await until(() => r!.pointer().x === 110);
    expect(r.pointer()).toEqual({ x: 110, y: 80, width: 1000, height: 800 });
  });

  it('says when Accessibility permission is missing', async () => {
    r = new MacInputReceiver(startFixture({ HELPER_TRUSTED: '0' }), 0);
    await r.ensure();
    await until(() => !!r!.status().note);
    expect(r.status().note).toContain('손쉬운 사용');
  });

  it('restarts the helper after it stops', async () => {
    let starts = 0;
    const start: StartHelper = async () => {
      starts++;
      return startFixture()();
    };
    r = new MacInputReceiver(start, 0);
    await r.ensure();
    r.handle({ t: 'text', text: 'crash' });
    await until(() => (r!.status().note ?? '').includes('멈췄어요'));
    r.handle({ t: 'move', dx: 1, dy: 1 });
    await r.ensure();
    expect(starts).toBe(2);
  });

  it('reports a helper that cannot start, and waits before trying again', async () => {
    let t = 0;
    let starts = 0;
    r = new MacInputReceiver(async () => {
      starts++;
      throw new Error('xcrun: error: no developer tools');
    }, 5000, () => t);
    t = 10_000;
    await r.ensure();
    expect(r.status().note).toContain('no developer tools');
    await r.ensure();
    expect(starts).toBe(1);
    t += 5001;
    await r.ensure();
    expect(starts).toBe(2);
  });
});

describe('MacInputReceiver errors and updates', () => {
  it('survives a helper binary that cannot run, and says so', async () => {
    const r = new MacInputReceiver(async () => spawn('/nonexistent/trackpad-helper', [], { stdio: ['pipe', 'pipe', 'pipe'] }), 0);
    await r.ensure();
    await until(() => (r.status().note ?? '').includes('실행하지 못했어요'));
    r.close();
  });

  it('tells subscribers when the helper reports, without waiting for more input', async () => {
    const r = new MacInputReceiver(startFixture({ HELPER_TRUSTED: '0' }), 0);
    const seen: (string | undefined)[] = [];
    const off = r.subscribe(() => seen.push(r.status().note));
    r.handle({ t: 'move', dx: 1, dy: 1 });
    await until(() => seen.some((n) => n?.includes('손쉬운 사용')));
    off();
    r.close();
  });
});

describe('chooseInputReceiver', () => {
  it('is real only on macOS, with pairing on, outside demo mode', () => {
    const base = { platform: 'darwin', demo: false, paired: true };
    expect(chooseInputReceiver(base)).toBeInstanceOf(MacInputReceiver);
    expect(chooseInputReceiver({ ...base, platform: 'linux' })).toBeInstanceOf(FakeInputReceiver);
    expect(chooseInputReceiver({ ...base, paired: false }).status().note).toContain('PANEL_PAIRING_CODE');
    expect(chooseInputReceiver({ ...base, demo: true })).toBeInstanceOf(FakeInputReceiver);
    expect(chooseInputReceiver({ ...base, setting: 'fake' })).toBeInstanceOf(FakeInputReceiver);
  });
});

describe('Swift helper source', () => {
  it('maps the same keys and shortcuts the server accepts', async () => {
    const { KEYS, SHORTCUTS } = await import('./trackpad.js');
    const swift = readFileSync(HELPER_SOURCE, 'utf8');
    for (const k of KEYS) expect(swift).toContain(`"${k}":`);
    for (const s of SHORTCUTS) expect(swift).toContain(`"${s}":`);
  });
});
