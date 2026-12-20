import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { FakeInputReceiver, type InputEvent, type InputReceiver, type Pointer, type ReceiverStatus } from './trackpad.js';

/** Swift source of the helper that posts pointer and key events on macOS. */
export const HELPER_SOURCE = fileURLToPath(new URL('../native/trackpad-helper.swift', import.meta.url));
/** Compiled helpers live under data/ (git-ignored), named by the source hash so an edit rebuilds them. */
const HELPER_DIR = fileURLToPath(new URL('../../../data/bin', import.meta.url));

/** Starts the helper process. Injectable so tests can use a stand-in script. */
export type StartHelper = () => Promise<ChildProcessWithoutNullStreams>;

const run = (file: string, args: string[]) =>
  new Promise<void>((resolve, reject) =>
    execFile(file, args, { timeout: 180_000 }, (err, _out, stderr) =>
      err ? reject(new Error(String(stderr || err.message).trim().split('\n').slice(-3).join(' '))) : resolve(),
    ),
  );

/** Compiles the Swift helper once (needs Xcode Command Line Tools: `xcode-select --install`) and starts it. */
export const startSwiftHelper: StartHelper = async () => {
  const source = readFileSync(HELPER_SOURCE);
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 12);
  const binary = join(HELPER_DIR, `trackpad-helper-${hash}`);
  if (!existsSync(binary)) {
    mkdirSync(dirname(binary), { recursive: true });
    await run('/usr/bin/xcrun', ['swiftc', '-O', HELPER_SOURCE, '-o', binary]);
  }
  return spawn(binary, [], { stdio: ['pipe', 'pipe', 'pipe'] });
};

/**
 * Real pointer and key input on macOS through a small Swift helper process.
 * The server has already validated every input; the helper only maps it to CGEvents.
 * The helper starts on the first input, and again (at most every few seconds) if it stops.
 */
export class MacInputReceiver implements InputReceiver {
  private child: ChildProcessWithoutNullStreams | null = null;
  private starting: Promise<void> | null = null;
  private lastStart = 0;
  private last: Pointer = { x: 0, y: 0, width: 1440, height: 900 };
  private state: ReceiverStatus = { real: true, note: '처음 입력 때 Mac 도우미를 준비해요' };
  private listeners = new Set<() => void>();
  /** Whether the running helper has reported its Accessibility permission yet, and who waits for that. */
  private reported = false;
  private reportWaiters = new Set<() => void>();

  constructor(
    private readonly start: StartHelper = startSwiftHelper,
    private readonly retryMs = 5000,
    private readonly now: () => number = Date.now,
  ) {}

  handle(e: InputEvent) {
    if (this.child) {
      this.child.stdin.write(`${JSON.stringify(e)}\n`);
      return;
    }
    // Inputs that arrive while the helper is starting are dropped: replaying old moves later would jump the pointer.
    void this.ensure();
  }

  pointer(): Pointer {
    return this.last;
  }

  status(): ReceiverStatus {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setState(state: ReceiverStatus) {
    this.state = state;
    this.changed();
  }

  private changed() {
    for (const l of this.listeners) l();
  }

  /** Starts the helper if it is not running. Resolves once it runs or has failed. */
  ensure(): Promise<void> {
    if (this.child) return Promise.resolve();
    if (this.starting) return this.starting;
    if (this.now() - this.lastStart < this.retryMs) return Promise.resolve();
    this.lastStart = this.now();
    this.setState({ real: true, note: 'Mac 도우미 준비 중' });
    this.starting = this.start()
      .then((child) => this.attach(child))
      .catch((err) => {
        this.setState({ real: true, note: `Mac 도우미를 시작하지 못했어요: ${err instanceof Error ? err.message : String(err)}` });
      })
      .finally(() => {
        this.starting = null;
      });
    return this.starting;
  }

  /**
   * Starts the helper if needed and waits (up to `timeoutMs`) until it has said whether it may post input,
   * so `status()` is the helper's own answer and not the moment between start and its first report.
   */
  async ready(timeoutMs = 3000): Promise<void> {
    await this.ensure();
    if (!this.child || this.reported) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.reportWaiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      this.reportWaiters.add(done);
    });
  }

  private report() {
    this.reported = true;
    for (const w of [...this.reportWaiters]) w();
  }

  close() {
    this.child?.kill();
    this.child = null;
  }

  private attach(child: ChildProcessWithoutNullStreams) {
    this.child = child;
    this.reported = false;
    this.setState({ real: true });
    child.stdin.on('error', () => {});
    // A binary that cannot run (e.g. lost its execute bit) emits 'error'; without a listener it would stop the server.
    child.on('error', (err) => {
      if (this.child !== child) return;
      this.child = null;
      this.report();
      this.setState({ real: true, note: `Mac 도우미를 실행하지 못했어요: ${err.message}. 다음 입력 때 다시 시도해요` });
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(line);
      } catch {
        return;
      }
      const n = (k: string) => (typeof m[k] === 'number' ? (m[k] as number) : 0);
      if (m.t === 'pointer') {
        this.last = { x: n('x'), y: n('y'), width: n('width') || 1, height: n('height') || 1 };
        this.changed();
      }
      if (m.t === 'status') {
        this.setState(
          m.trusted
            ? { real: true }
            : { real: true, note: 'Mac의 손쉬운 사용 권한이 필요해요: 시스템 설정 > 개인정보 보호 및 보안 > 손쉬운 사용에서 허용한 뒤 서버를 다시 시작하세요' },
        );
        this.report();
      }
    });
    child.on('exit', (code) => {
      if (this.child !== child) return;
      this.child = null;
      this.report();
      this.setState({ real: true, note: `Mac 도우미가 멈췄어요 (code ${code}). 다음 입력 때 다시 시작해요` });
    });
  }
}

/**
 * Picks the trackpad receiver for this machine. Real only on macOS, outside demo mode, with pairing on
 * (so nobody else on the network can type on the Mac) and unless `TRACKPAD=fake`.
 */
export function chooseInputReceiver(opts: { platform: string; demo: boolean; paired: boolean; setting?: string }): InputReceiver {
  const fake = (note: string) => new FakeInputReceiver(1440, 900, 200, note);
  if (opts.demo) return fake('데모 모드: Mac 포인터는 움직이지 않고 미리보기만 움직여요');
  if (opts.setting === 'fake') return fake('TRACKPAD=fake: Mac 포인터는 움직이지 않아요');
  if (opts.platform !== 'darwin') return fake('Mac이 아닌 곳에서 실행 중이라 미리보기만 움직여요');
  if (!opts.paired) return fake('PANEL_PAIRING_CODE를 설정해야 Mac을 진짜로 움직여요');
  return new MacInputReceiver();
}
