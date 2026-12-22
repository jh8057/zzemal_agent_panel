import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { InputReceiver } from './trackpad.js';
import type { MacInputReceiver } from './trackpadMac.js';

/** A saved prompt: a title for the button and the text that goes into the AI's input box. */
export type Prompt = { id: number; title: string; body: string; uses: number; lastUsed: string | null; created: string; updated: string };

export const MAX_TITLE = 60;
export const MAX_BODY = 4000;

/** Prompts a new database starts with, so the tab is useful before the owner writes their own. */
export const STARTER_PROMPTS: { title: string; body: string }[] = [
  {
    title: '이어서 하기',
    body: '어디까지 진행했는지 최근 작업 기록과 변경 사항을 보고 짧게 알려준 뒤, 남은 작업을 이어서 진행해줘.',
  },
  {
    title: '계획 먼저',
    body: '바로 고치지 말고, 먼저 관련 파일을 읽고 무엇을 어떻게 바꿀지 계획을 짧게 보여줘. 내가 좋다고 하면 그때 시작해.',
  },
  {
    title: '제안만',
    body: '수정은 하지 말고, 지금 상태에서 고치거나 더하면 좋을 점을 중요한 순서대로 번호를 붙여 제안만 해줘.',
  },
  {
    title: '제안대로 진행',
    body: '방금 제안한 내용 전부 진행해줘. 기존 스타일과 구조는 깨지지 않게 그대로 따르고, 끝나면 무엇을 바꿨는지 짧게 알려줘.',
  },
  {
    title: '한 번 더 리뷰',
    body: '지금까지 바꾼 내용을 diff로 다시 보고, 버그나 빠진 부분, 요청과 다르게 된 곳이 있는지 검토해줘. 문제가 있으면 고치고 무엇을 고쳤는지 알려줘.',
  },
  {
    title: 'md로 정리',
    body: '지금까지 이야기한 내용과 결정한 것, 다음에 할 일을 md 파일로 정리해서 알맞은 위치에 저장해줘.',
  },
  {
    title: '커밋하고 push',
    body: '변경 사항을 확인하고 커밋한 뒤 push까지 해줘. 올리면 안 되는 파일이나 비밀값이 섞였는지 먼저 확인해줘.',
  },
];

type Row = { id: number; title: string; body: string; uses: number; last_used: string | null; created: string; updated: string };
const toPrompt = (r: Row): Prompt => ({ id: r.id, title: r.title, body: r.body, uses: r.uses, lastUsed: r.last_used, created: r.created, updated: r.updated });

/** Checks a prompt from the iPad. Returns the cleaned fields or a Korean reason. */
export function parsePromptInput(raw: unknown): { ok: true; title: string; body: string } | { ok: false; error: string } {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const title = typeof o.title === 'string' ? o.title.replace(/\s+/g, ' ').trim() : '';
  const body = typeof o.body === 'string' ? o.body.replace(/\r\n?/g, '\n').trim() : '';
  if (!title) return { ok: false, error: '제목을 적어 주세요' };
  if (title.length > MAX_TITLE) return { ok: false, error: `제목은 ${MAX_TITLE}자까지예요` };
  if (!body) return { ok: false, error: '프롬프트 내용을 적어 주세요' };
  if (body.length > MAX_BODY) return { ok: false, error: `내용은 ${MAX_BODY}자까지예요` };
  // Control characters other than newline and tab would act as keys when pasted into a terminal.
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(body)) return { ok: false, error: '내용에 쓸 수 없는 제어 문자가 있어요' };
  return { ok: true, title, body };
}

/** The prompt library, in the panel's SQLite file. */
export class PromptStore {
  private db: DatabaseSync;

  /** `path` is a file path or `:memory:`. A new database gets the starter prompts. */
  constructor(path: string, private now: () => Date = () => new Date(), starters = STARTER_PROMPTS) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    const existed = this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'prompts'").get();
    this.db.exec(`CREATE TABLE IF NOT EXISTS prompts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      uses INTEGER NOT NULL DEFAULT 0,
      last_used TEXT,
      created TEXT NOT NULL,
      updated TEXT NOT NULL
    )`);
    if (!existed) for (const p of starters) this.add(p);
  }

  /** Oldest first, so buttons stay where the owner put them. */
  list(): Prompt[] {
    return (this.db.prepare('SELECT * FROM prompts ORDER BY id').all() as Row[]).map(toPrompt);
  }

  get(id: number): Prompt | undefined {
    const row = this.db.prepare('SELECT * FROM prompts WHERE id = ?').get(id) as Row | undefined;
    return row && toPrompt(row);
  }

  add(p: { title: string; body: string }): Prompt {
    const at = this.now().toISOString();
    const { lastInsertRowid } = this.db.prepare('INSERT INTO prompts (title, body, created, updated) VALUES (?, ?, ?, ?)').run(p.title, p.body, at, at);
    return this.get(Number(lastInsertRowid))!;
  }

  update(id: number, p: { title: string; body: string }): Prompt | undefined {
    if (!this.get(id)) return undefined;
    this.db.prepare('UPDATE prompts SET title = ?, body = ?, updated = ? WHERE id = ?').run(p.title, p.body, this.now().toISOString(), id);
    return this.get(id);
  }

  remove(id: number): boolean {
    return Number(this.db.prepare('DELETE FROM prompts WHERE id = ?').run(id).changes) > 0;
  }

  /** Counts a use (a paste on the Mac). */
  used(id: number): Prompt | undefined {
    this.db.prepare('UPDATE prompts SET uses = uses + 1, last_used = ? WHERE id = ?').run(this.now().toISOString(), id);
    return this.get(id);
  }

  close() {
    this.db.close();
  }
}

/** What happened on the Mac. `real: false` means nothing reached it, and `note` says why. */
export type PasteResult = { real: boolean; note?: string };

/** Puts a prompt into whatever input box has focus on the Mac, optionally pressing Enter to send it. */
export interface PromptPaster {
  paste(text: string, submit: boolean): Promise<PasteResult>;
}

/** Records pastes and touches nothing on the Mac (tests, demo, other systems). */
export class FakePromptPaster implements PromptPaster {
  readonly log: { text: string; submit: boolean }[] = [];
  constructor(private note = 'Mac에는 붙여넣지 않았어요') {}
  async paste(text: string, submit: boolean): Promise<PasteResult> {
    this.log.push({ text, submit });
    return { real: false, note: this.note };
  }
}

/** Puts text on the Mac clipboard. Injectable for tests. */
export type CopyToClipboard = (text: string) => Promise<void>;

/** `/usr/bin/pbcopy` with the text on stdin: fixed path, no arguments, no shell. UTF-8 so Hangul survives. */
export const pbcopy: CopyToClipboard = (text) =>
  new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/pbcopy', [], { shell: false, env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' } });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('클립보드에 넣는 데 시간이 너무 걸렸어요'));
    }, 5000);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`pbcopy가 실패했어요 (code ${code})`));
    });
    child.stdin.end(text, 'utf8');
  });

/**
 * Real paste on macOS: the text goes to the clipboard with pbcopy, then the trackpad helper presses ⌘V
 * (and Enter when asked). Pasting keeps line breaks and Hangul intact, where typing key by key would not.
 */
export class MacPromptPaster implements PromptPaster {
  /** One paste at a time: two at once would share the clipboard and could both paste the second prompt. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly receiver: Pick<MacInputReceiver, 'ready' | 'handle' | 'status'>,
    private readonly copy: CopyToClipboard = pbcopy,
    private readonly submitDelayMs = 200,
  ) {}

  paste(text: string, submit: boolean): Promise<PasteResult> {
    const run = this.queue.then(() => this.pasteNow(text, submit));
    this.queue = run.catch(() => {});
    return run;
  }

  private async pasteNow(text: string, submit: boolean): Promise<PasteResult> {
    await this.copy(text);
    // The helper drops input while it starts, and its permission report comes just after: wait for both.
    await this.receiver.ready();
    const status = this.receiver.status();
    if (status.note) return { real: true, note: `클립보드에 넣었어요. ${status.note}` };
    this.receiver.handle({ t: 'shortcut', combo: 'cmd+v' });
    if (submit) {
      await new Promise((r) => setTimeout(r, this.submitDelayMs));
      this.receiver.handle({ t: 'key', key: 'enter' });
    }
    return { real: true };
  }
}

/**
 * Real paste only where the trackpad is real (macOS, pairing on, not demo, `TRACKPAD` not fake): it presses ⌘V
 * through the same helper. Elsewhere a fake that says why nothing reached the Mac.
 */
export function choosePromptPaster(
  receiver: InputReceiver,
  opts: { platform: string; demo: boolean; paired: boolean; setting?: string },
  isMac: (r: InputReceiver) => r is MacInputReceiver,
): PromptPaster {
  if (isMac(receiver)) return new MacPromptPaster(receiver);
  const fake = (why: string) => new FakePromptPaster(`Mac에는 붙여넣지 않았어요 (${why})`);
  if (opts.demo) return fake('데모 모드');
  if (opts.setting === 'fake') return fake('TRACKPAD=fake');
  if (opts.platform !== 'darwin') return fake('Mac이 아닌 곳에서 실행 중');
  if (!opts.paired) return fake('PANEL_PAIRING_CODE가 없음');
  return fake('트랙패드가 미리보기 모드');
}
