import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { chooseMediaControl, FakeMediaControl, MacMediaControl, parseVolume, parseVolumeSettings } from './media.js';
import { Pairing } from './pairing.js';
import { FakeInputReceiver, parseInput, type InputEvent, type InputReceiver } from './trackpad.js';
import { MacInputReceiver } from './trackpadMac.js';

const json = (body: unknown) => ({ method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** A stand-in for osascript that keeps a volume and records every script line. */
function fakeScript(start = 30) {
  let volume = start;
  const lines: string[] = [];
  const run = async (line: string) => {
    lines.push(line);
    const set = /^set volume output volume (\d+)$/.exec(line);
    if (set) volume = Number(set[1]);
    return `output volume:${volume}, input volume:50, alert volume:100, output muted:false`;
  };
  return { lines, run };
}

function helper(note?: string) {
  const sent: InputEvent[] = [];
  return { sent, receiver: { ready: async () => {}, handle: (e: InputEvent) => void sent.push(e), status: () => ({ real: true, note }) } };
}

describe('volume and media input', () => {
  it('accepts only a whole number from 0 to 100', () => {
    expect([0, 55, 100].map(parseVolume)).toEqual([0, 55, 100]);
    expect([-1, 101, 2.5, '50', null, Number.NaN].map(parseVolume)).toEqual([null, null, null, null, null, null]);
  });

  it('lets only the fixed media keys through the trackpad socket', () => {
    expect(parseInput({ t: 'media', key: 'play' })).toEqual({ t: 'media', key: 'play' });
    expect(parseInput({ t: 'media', key: 'next' })).toEqual({ t: 'media', key: 'next' });
    expect(parseInput({ t: 'media', key: 'eject' })).toBeNull();
    expect(parseInput({ t: 'media', key: 'play; rm -rf /' })).toBeNull();
  });

  it('reads the volume and mute from get volume settings', () => {
    expect(parseVolumeSettings('output volume:44, input volume:50, alert volume:100, output muted:true')).toEqual({ volume: 44, muted: true });
    expect(parseVolumeSettings('missing value')).toEqual({ volume: null, muted: null });
  });
});

describe('MacMediaControl', () => {
  it('sets the volume with a fixed AppleScript line and reads it back', async () => {
    const script = fakeScript();
    const media = new MacMediaControl(helper().receiver, script.run);
    expect(await media.setVolume(65)).toEqual({ volume: 65, muted: false, real: true });
    expect(script.lines).toEqual(['set volume output volume 65', 'get volume settings']);
    await expect(media.setVolume(150)).rejects.toThrow('0에서 100');
    expect(script.lines).toHaveLength(2);
  });

  it('presses media keys through the trackpad helper', async () => {
    const h = helper();
    const media = new MacMediaControl(h.receiver, fakeScript().run);
    await media.press('play');
    await media.press('next');
    expect(h.sent).toEqual([
      { t: 'media', key: 'play' },
      { t: 'media', key: 'next' },
    ]);
  });

  it('says why when the helper has no Accessibility permission, and sends nothing', async () => {
    const h = helper('손쉬운 사용 권한이 필요해요');
    const state = await new MacMediaControl(h.receiver, fakeScript().run).press('play');
    expect(state.note).toBe('손쉬운 사용 권한이 필요해요');
    expect(h.sent).toEqual([]);
  });
});

describe('chooseMediaControl', () => {
  const isMac = (r: InputReceiver): r is MacInputReceiver => r instanceof MacInputReceiver;
  it('is real only with the real trackpad, and otherwise says why', async () => {
    const fake = new FakeInputReceiver();
    const why = async (opts: Parameters<typeof chooseMediaControl>[1]) => (await chooseMediaControl(fake, opts, isMac).state()).note;
    expect(await why({ platform: 'darwin', demo: true, paired: true })).toContain('데모 모드');
    expect(await why({ platform: 'linux', demo: false, paired: true })).toContain('Mac이 아닌 곳');
    expect(await why({ platform: 'darwin', demo: false, paired: false })).toContain('PANEL_PAIRING_CODE');
    expect(chooseMediaControl(new MacInputReceiver(async () => Promise.reject(new Error('no'))), { platform: 'darwin', demo: false, paired: true }, isMac)).toBeInstanceOf(MacMediaControl);
  });
});

describe('/api/media', () => {
  it('reads and sets the volume, presses keys, and refuses anything else', async () => {
    const media = new FakeMediaControl('데모 모드');
    const app = createApp({ media });
    expect(await (await app.request('/api/media')).json()).toEqual({ volume: 40, muted: false, real: false, note: '데모 모드' });

    const set = await app.request('/api/media/volume', json({ level: 70 }));
    expect(await set.json()).toMatchObject({ volume: 70 });

    for (const bad of [{ level: 101 }, { level: '70' }, { level: 7.5 }, {}]) {
      expect((await app.request('/api/media/volume', json(bad))).status).toBe(400);
    }

    expect((await app.request('/api/media/play', { method: 'POST' })).status).toBe(200);
    expect((await app.request('/api/media/previous', { method: 'POST' })).status).toBe(200);
    expect((await app.request('/api/media/shutdown', { method: 'POST' })).status).toBe(400);
    expect(media.pressed).toEqual(['play', 'previous']);
  });

  it('needs the pairing cookie once a pairing code is set', async () => {
    const app = createApp({ pairing: new Pairing('123456') });
    expect((await app.request('/api/media')).status).toBe(401);
    expect((await app.request('/api/media/play', { method: 'POST' })).status).toBe(401);
  });

  it('reports a failure on the Mac as 502 with the reason', async () => {
    const media = new MacMediaControl(helper().receiver, async () => {
      throw new Error('osascript가 응답하지 않아요');
    });
    const res = await createApp({ media }).request('/api/media');
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'media_failed', message: 'osascript가 응답하지 않아요' });
  });
});
