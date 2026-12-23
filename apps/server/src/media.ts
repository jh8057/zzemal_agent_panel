import { execFile } from 'node:child_process';
import type { MacInputReceiver } from './trackpadMac.js';
import { MEDIA_KEYS, type InputReceiver, type MediaKey } from './trackpad.js';

export { MEDIA_KEYS, type MediaKey };

export const isMediaKey = (v: unknown): v is MediaKey => (MEDIA_KEYS as readonly unknown[]).includes(v);

/** A whole number from 0 to 100, or null. */
export function parseVolume(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100 ? v : null;
}

/** The Mac's output volume (0 to 100) and mute, or null when unknown. `real: false` means nothing reached the Mac and `note` says why. */
export type MediaState = { volume: number | null; muted: boolean | null; real: boolean; note?: string };

/** Volume and play / pause / next / previous on the Mac. */
export interface MediaControl {
  state(): Promise<MediaState>;
  /** `level` is already checked with `parseVolume`. */
  setVolume(level: number): Promise<MediaState>;
  press(key: MediaKey): Promise<MediaState>;
}

/** Keeps a volume in memory and records key presses. Touches nothing on the Mac (tests, demo, other systems). */
export class FakeMediaControl implements MediaControl {
  readonly pressed: MediaKey[] = [];
  private volume = 40;

  constructor(private readonly note = 'Mac의 음량은 바뀌지 않아요') {}

  async state(): Promise<MediaState> {
    return { volume: this.volume, muted: false, real: false, note: this.note };
  }

  async setVolume(level: number): Promise<MediaState> {
    this.volume = level;
    return this.state();
  }

  async press(key: MediaKey): Promise<MediaState> {
    this.pressed.push(key);
    return this.state();
  }
}

/** Runs one AppleScript line with `/usr/bin/osascript` (fixed path, no shell) and returns its output. Injectable for tests. */
export type RunAppleScript = (line: string) => Promise<string>;

export const osascript: RunAppleScript = (line) =>
  new Promise((resolve, reject) => {
    execFile('/usr/bin/osascript', ['-e', line], { timeout: 5000, shell: false }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).trim().split('\n')[0]));
      else resolve(String(stdout).trim());
    });
  });

/** Reads "output volume:40, input volume:50, alert volume:100, output muted:false" from `get volume settings`. */
export function parseVolumeSettings(text: string): { volume: number | null; muted: boolean | null } {
  const volume = /output volume:\s*(\d+)/.exec(text);
  const muted = /output muted:\s*(true|false)/.exec(text);
  return { volume: volume ? Number(volume[1]) : null, muted: muted ? muted[1] === 'true' : null };
}

/**
 * Real control on macOS. Volume through AppleScript's `set volume output volume N`, where N is a checked whole
 * number, so no text from the iPad ever reaches the script. Media keys through the trackpad helper, which posts
 * the same events as the keyboard's play and skip keys (needs the helper's Accessibility permission).
 */
export class MacMediaControl implements MediaControl {
  constructor(
    private readonly receiver: Pick<MacInputReceiver, 'ready' | 'handle' | 'status'>,
    private readonly run: RunAppleScript = osascript,
  ) {}

  async state(): Promise<MediaState> {
    return { ...parseVolumeSettings(await this.run('get volume settings')), real: true };
  }

  async setVolume(level: number): Promise<MediaState> {
    const n = parseVolume(level);
    if (n === null) throw new Error('음량은 0에서 100 사이의 정수예요');
    await this.run(`set volume output volume ${n}`);
    return this.state();
  }

  async press(key: MediaKey): Promise<MediaState> {
    // The helper drops input while it starts, and reports its permission just after: wait for both.
    await this.receiver.ready();
    const note = this.receiver.status().note;
    if (!note) this.receiver.handle({ t: 'media', key });
    const state = await this.state();
    return note ? { ...state, note } : state;
  }
}

/** Real only where the trackpad is real (macOS, pairing on, not demo, `TRACKPAD` not fake); elsewhere a fake that says why. */
export function chooseMediaControl(
  receiver: InputReceiver,
  opts: { platform: string; demo: boolean; paired: boolean; setting?: string },
  isMac: (r: InputReceiver) => r is MacInputReceiver,
): MediaControl {
  if (isMac(receiver)) return new MacMediaControl(receiver);
  const fake = (why: string) => new FakeMediaControl(`Mac의 음량은 바뀌지 않아요 (${why})`);
  if (opts.demo) return fake('데모 모드');
  if (opts.setting === 'fake') return fake('TRACKPAD=fake');
  if (opts.platform !== 'darwin') return fake('Mac이 아닌 곳에서 실행 중');
  if (!opts.paired) return fake('PANEL_PAIRING_CODE가 없음');
  return fake('트랙패드가 미리보기 모드');
}
