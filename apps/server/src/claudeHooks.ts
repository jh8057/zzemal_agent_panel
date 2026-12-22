import { open as openFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve, sep } from 'node:path';
import type { EventStore } from './events.js';

/**
 * Claude Code hooks → Activity tab.
 *
 * Claude Code's HTTP hooks POST each hook's JSON input to the panel. Each session becomes a conversation:
 * - UserPromptSubmit logs the person's request (`prompt`).
 * - PreToolUse adds a running step, described in plain language when Claude gave a description;
 *   PostToolUse / PostToolUseFailure finish it. A shell command that only exited non-zero is a `warn`, not an error.
 * - Notification logs "Claude needs you" (`notice`).
 * - Stop logs Claude's last answer (`reply`) and closes steps left running; SessionEnd closes them too.
 * The panel never answers with a decision, so hooks only observe and never change what Claude Code does.
 *
 * Codex hooks arrive the same way through `scripts/codex-hook.mjs` (Codex runs commands, not HTTP hooks),
 * with these differences: rows are labelled `codex · <folder>`, file edits come as `apply_patch` with the patch
 * in `tool_input.command`, PermissionRequest stands in for Notification, and Stop carries the answer itself.
 */
export type HookSource = 'claude' | 'codex';

export type HookInput = {
  hook_event_name?: unknown;
  session_id?: unknown;
  cwd?: unknown;
  tool_name?: unknown;
  tool_input?: unknown;
  tool_use_id?: unknown;
  tool_response?: unknown;
  error?: unknown;
  prompt?: unknown;
  message?: unknown;
  transcript_path?: unknown;
  last_assistant_message?: unknown;
};

/** Reads Claude's last answer from a session transcript. Injectable for tests. */
export type TranscriptReader = (path: string) => Promise<string | undefined>;

const SUMMARY = 200;
const MAX_OPEN = 500;
/** Longest request / answer kept. The iPad shows a few lines and expands on tap. */
const MESSAGE = 1500;
/** A step still running after this long gets closed (its PostToolUse never came). */
export const STALE_MS = 30 * 60_000;

const oneLine = (s: string, max = SUMMARY) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

const message = (s: string) => {
  const t = s.trim();
  return t.length > MESSAGE ? `${t.slice(0, MESSAGE - 1)}…` : t;
};

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);

const ownedBy = (source: HookSource, agent: string) => agent === source || agent.startsWith(`${source} · `);

/** Agent label: "claude · <project folder>" (or "codex · …"). */
export function agentName(cwd: unknown, source: HookSource = 'claude'): string {
  const dir = str(cwd)?.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
  return dir ? `${source} · ${dir}` : source;
}

const PATCH_FILE = /^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm;

/** Paths a Codex `apply_patch` touches, from its patch text. Empty when the text is not a patch. */
export function patchFiles(patch: unknown): string[] {
  if (typeof patch !== 'string' || !patch.trimStart().startsWith('*** Begin Patch')) return [];
  const files: string[] = [];
  for (const m of patch.matchAll(PATCH_FILE)) {
    const f = m[1]!.trim();
    if (f && !files.includes(f)) files.push(f);
  }
  return files;
}

/** One readable line for a tool's input: the command, path, pattern or URL, else the first string field. */
export function summarizeInput(input: unknown): string {
  if (typeof input === 'string') return oneLine(input);
  if (!input || typeof input !== 'object') return '';
  const o = input as Record<string, unknown>;
  const patched = patchFiles(o.command);
  if (patched.length) return oneLine(patched.join(', '));
  // Codex may send a shell command as an argument list.
  if (Array.isArray(o.command) && o.command.every((a) => typeof a === 'string')) return oneLine(o.command.join(' '));
  for (const key of ['command', 'file_path', 'notebook_path', 'path', 'pattern', 'url', 'query', 'description', 'prompt']) {
    const v = str(o[key]);
    if (v) return oneLine(v);
  }
  const first = Object.values(o).find((v) => typeof v === 'string') as string | undefined;
  return first ? oneLine(first) : '';
}

const fileName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? p;

const FILE_VERB: Record<string, string> = { Read: '읽기', Write: '쓰기', Edit: '고치기', MultiEdit: '고치기', NotebookEdit: '고치기' };

/**
 * What the step is for, in plain language. Claude writes a description for shell commands and subagents;
 * for file and search tools the file name or query says enough. Undefined when only the raw input would do.
 */
export function describeStep(tool: string, input: unknown): string | undefined {
  const o = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const description = str(o.description);
  if (description) return oneLine(description);
  const patched = patchFiles(o.command);
  if (patched.length === 1) return `${fileName(patched[0]!)} 고치기`;
  if (patched.length > 1) return `${fileName(patched[0]!)} 외 ${patched.length - 1}개 고치기`;
  const file = str(o.file_path) ?? str(o.notebook_path);
  if (file) return `${fileName(file)} ${FILE_VERB[tool] ?? '다루기'}`;
  const pattern = str(o.pattern);
  if (tool === 'Grep' && pattern) return `"${oneLine(pattern, 60)}" 찾기`;
  if (tool === 'Glob' && pattern) return `${oneLine(pattern, 60)} 파일 찾기`;
  const query = str(o.query);
  if (tool === 'WebSearch' && query) return `웹 검색: ${oneLine(query, 80)}`;
  const url = str(o.url);
  if (tool === 'WebFetch' && url) return `웹 페이지 읽기: ${oneLine(url, 80)}`;
  return undefined;
}

/** One readable line for a tool's result. Full outputs (file contents and so on) are not stored. */
export function summarizeResult(response: unknown): string {
  if (typeof response === 'string') return oneLine(response.split('\n').find((l) => l.trim()) ?? '') || '완료';
  if (response && typeof response === 'object') {
    const o = response as Record<string, unknown>;
    const out = str(o.stdout) ?? str(o.stderr);
    if (out) return oneLine(out.split('\n').find((l) => l.trim()) ?? '');
  }
  return '완료';
}

/**
 * A failed call. Claude Code reports a shell command that exited non-zero as a failure ("Exit code 1 …"),
 * though grep finding nothing or a test run with failures is normal work: that is a `warn`.
 */
export function classifyFailure(error: unknown): { status: 'warn' | 'error'; text: string } {
  const raw = str(error) ?? '실패';
  const exit = /^\s*Exit code (\d+)\s*/i.exec(raw);
  if (!exit) return { status: 'error', text: oneLine(raw) };
  const rest = raw.slice(exit[0].length).split('\n').find((l) => l.trim());
  return { status: 'warn', text: oneLine(`종료 코드 ${exit[1]}${rest ? ` · ${rest}` : ''}`) };
}

/** Only transcripts Claude Code writes under ~/.claude are read. */
export function allowedTranscript(path: string, home = homedir()): boolean {
  const full = resolve(path);
  return full.endsWith('.jsonl') && full.startsWith(resolve(home, '.claude') + sep);
}

/** The text of the last main-thread assistant message in a Claude Code transcript (JSON lines). */
export function lastAssistantText(jsonl: string): string | undefined {
  const lines = jsonl.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!.trim();
    if (!line.includes('"assistant"')) continue;
    try {
      const o = JSON.parse(line) as { type?: string; isSidechain?: boolean; message?: { content?: unknown } };
      if (o.type !== 'assistant' || o.isSidechain) continue;
      const content = o.message?.content;
      const text = Array.isArray(content)
        ? content
            .filter((c): c is { type: 'text'; text: string } => !!c && c.type === 'text' && typeof c.text === 'string')
            .map((c) => c.text)
            .join('\n')
        : typeof content === 'string'
          ? content
          : '';
      if (text.trim()) return text;
    } catch {
      // A partial first line from reading the tail: skip it.
    }
  }
  return undefined;
}

const TAIL = 512 * 1024;

export const readTranscript: TranscriptReader = async (path) => {
  if (!allowedTranscript(path)) return undefined;
  const file = await openFile(path, 'r').catch(() => undefined);
  if (!file) return undefined;
  try {
    const { size } = await file.stat();
    const length = Math.min(size, TAIL);
    const buf = Buffer.alloc(length);
    await file.read(buf, 0, length, size - length);
    return lastAssistantText(buf.toString('utf8'));
  } finally {
    await file.close();
  }
};

type Open = { eventId: number; session: string; started: number };

export class ClaudeHooks {
  /** tool_use_id → open row. */
  private open = new Map<string, Open>();

  constructor(
    private events: EventStore,
    private clock: () => number = Date.now,
    private transcript: TranscriptReader = readTranscript,
    private source: HookSource = 'claude',
  ) {
    // After a restart the open map is empty, so rows left running by an earlier run can never finish: close them.
    for (const e of events.listOpen(MAX_OPEN)) {
      if (ownedBy(source, e.agent)) events.update(e.id, { status: 'error', error: '패널이 다시 시작돼서 결과를 받지 못했어요' });
    }
  }

  async handle(input: HookInput): Promise<void> {
    const name = str(input.hook_event_name);
    const tool = str(input.tool_name);
    const id = str(input.tool_use_id);
    const session = str(input.session_id) ?? '';
    const base = { agent: agentName(input.cwd, this.source), ...(session ? { session } : {}) };

    this.sweep();

    // The panel's own MCP tools already log themselves (show_card, request_approval).
    if (tool?.startsWith('mcp__panel__')) return;

    if (name === 'UserPromptSubmit') {
      const prompt = str(input.prompt);
      if (prompt) this.events.add({ ...base, kind: 'prompt', tool: '요청', input: message(prompt), status: 'ok' });
      return;
    }

    if (name === 'PreToolUse' && tool) {
      const row = this.events.add({ ...base, tool, ...this.stepText(tool, input.tool_input) });
      if (id) {
        this.open.set(id, { eventId: row.id, session, started: this.clock() });
        this.trim();
      }
      return;
    }

    if ((name === 'PostToolUse' || name === 'PostToolUseFailure') && tool) {
      let patch: { status: 'ok' | 'warn'; result: string } | { status: 'error'; error: string };
      if (name === 'PostToolUse') patch = { status: 'ok', result: summarizeResult(input.tool_response) };
      else {
        const f = classifyFailure(input.error);
        patch = f.status === 'warn' ? { status: 'warn', result: f.text } : { status: 'error', error: f.text };
      }
      const known = id ? this.open.get(id) : undefined;
      if (known) {
        this.open.delete(id!);
        this.events.update(known.eventId, { ...patch, durationMs: this.clock() - known.started });
      } else {
        // No PreToolUse seen (panel restarted, or only Post hooks configured): log it as finished.
        this.events.add({ ...base, tool, ...this.stepText(tool, input.tool_input), ...patch });
      }
      return;
    }

    if (name === 'Notification') {
      const text = str(input.message) ?? '확인이 필요해요';
      this.events.add({ ...base, kind: 'notice', tool: '알림', input: oneLine(text), status: 'ok' });
      return;
    }

    // Codex asks before running something: show it like Claude Code's "needs you" notification.
    if (name === 'PermissionRequest') {
      const what = tool ? this.stepText(tool, input.tool_input).input : '';
      this.events.add({ ...base, kind: 'notice', tool: '알림', input: oneLine(`승인을 기다려요${what ? `: ${what}` : ''}`), status: 'ok' });
      return;
    }

    if (name === 'Stop') {
      this.closeSession(session, '끝나지 않고 멈췄어요');
      let reply = str(input.last_assistant_message);
      const path = str(input.transcript_path);
      if (!reply && path) reply = await this.transcript(path).catch(() => undefined);
      this.events.add({ ...base, kind: 'reply', tool: '답변', input: reply ? message(reply) : '작업을 마쳤어요', status: 'ok' });
      return;
    }

    if (name === 'SessionEnd') this.closeSession(session, '세션이 끝났어요');
  }

  /** Steps whose result never came (interrupted, denied, or a hand-made test call) stop showing as running. */
  sweep(): void {
    const cutoff = this.clock() - STALE_MS;
    for (const [id, o] of this.open) {
      if (o.started > cutoff) continue;
      this.open.delete(id);
      this.events.update(o.eventId, { status: 'error', error: '응답이 없어 닫았어요' });
    }
    const tracked = new Set([...this.open.values()].map((o) => o.eventId));
    for (const e of this.events.listOpen(MAX_OPEN)) {
      if (ownedBy(this.source, e.agent) && e.status === 'running' && !tracked.has(e.id) && Date.parse(e.time) <= cutoff) {
        this.events.update(e.id, { status: 'error', error: '응답이 없어 닫았어요' });
      }
    }
  }

  /** `input` is the plain-language description when there is one; the raw command then goes to `detail`. */
  private stepText(tool: string, toolInput: unknown): { input: string; detail?: string } {
    const raw = summarizeInput(toolInput);
    const described = describeStep(tool, toolInput);
    if (!described) return { input: raw };
    return raw && raw !== described ? { input: described, detail: raw } : { input: described };
  }

  private closeSession(session: string, reason: string) {
    for (const [id, o] of this.open) {
      if (o.session !== session) continue;
      this.open.delete(id);
      this.events.update(o.eventId, { status: 'error', error: reason, durationMs: this.clock() - o.started });
    }
  }

  private trim() {
    while (this.open.size > MAX_OPEN) {
      const [oldest, o] = this.open.entries().next().value as [string, Open];
      this.open.delete(oldest);
      this.events.update(o.eventId, { status: 'error', error: '결과를 받지 못했어요' });
    }
  }
}
