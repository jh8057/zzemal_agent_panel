import type { EventStore } from './events.js';

/**
 * Claude Code hooks → Activity tab.
 *
 * Claude Code's HTTP hooks POST each hook's JSON input to the panel. We record tool calls only:
 * PreToolUse adds a running row, PostToolUse / PostToolUseFailure finish it, and Stop / SessionEnd
 * close rows left running (an interrupted call never gets its PostToolUse). The panel never answers
 * with a decision, so hooks only observe and never change what Claude Code does.
 */
export type HookInput = {
  hook_event_name?: unknown;
  session_id?: unknown;
  cwd?: unknown;
  tool_name?: unknown;
  tool_input?: unknown;
  tool_use_id?: unknown;
  tool_response?: unknown;
  error?: unknown;
};

const SUMMARY = 200;
const MAX_OPEN = 500;

const short = (s: string) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > SUMMARY ? `${one.slice(0, SUMMARY - 1)}…` : one;
};

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** Agent label: "claude · <project folder>". */
export function agentName(cwd: unknown): string {
  const dir = str(cwd)?.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
  return dir ? `claude · ${dir}` : 'claude';
}

/** One readable line for a tool's input: the command, path, pattern or URL, else the first string field. */
export function summarizeInput(input: unknown): string {
  if (typeof input === 'string') return short(input);
  if (!input || typeof input !== 'object') return '';
  const o = input as Record<string, unknown>;
  for (const key of ['command', 'file_path', 'notebook_path', 'path', 'pattern', 'url', 'query', 'description', 'prompt']) {
    const v = str(o[key]);
    if (v) return short(v);
  }
  const first = Object.values(o).find((v) => typeof v === 'string') as string | undefined;
  return first ? short(first) : '';
}

/** One readable line for a tool's result. Full outputs (file contents and so on) are not stored. */
export function summarizeResult(response: unknown): string {
  if (typeof response === 'string') return short(response.split('\n')[0] ?? '');
  if (response && typeof response === 'object') {
    const o = response as Record<string, unknown>;
    const out = str(o.stdout) ?? str(o.stderr);
    if (out) return short(out.split('\n').find((l) => l.trim()) ?? '');
  }
  return '완료';
}

type Open = { eventId: number; session: string; started: number };

export class ClaudeHooks {
  /** tool_use_id → open row. */
  private open = new Map<string, Open>();

  constructor(private events: EventStore, private clock: () => number = Date.now) {
    // After a restart the open map is empty, so rows left running by an earlier run can never finish: close them.
    for (const e of events.listOpen(MAX_OPEN)) {
      if (e.agent === 'claude' || e.agent.startsWith('claude · ')) {
        events.update(e.id, { status: 'error', error: '패널이 다시 시작돼서 결과를 받지 못했어요' });
      }
    }
  }

  handle(input: HookInput): void {
    const name = str(input.hook_event_name);
    const tool = str(input.tool_name);
    const id = str(input.tool_use_id);
    const session = str(input.session_id) ?? '';

    // The panel's own MCP tools already log themselves (show_card, request_approval).
    if (tool?.startsWith('mcp__panel__')) return;

    if (name === 'PreToolUse' && tool) {
      const row = this.events.add({ agent: agentName(input.cwd), tool, input: summarizeInput(input.tool_input) });
      if (id) {
        this.open.set(id, { eventId: row.id, session, started: this.clock() });
        this.trim();
      }
      return;
    }

    if ((name === 'PostToolUse' || name === 'PostToolUseFailure') && tool) {
      const failed = name === 'PostToolUseFailure';
      const message = failed ? short(str(input.error) ?? '실패') : summarizeResult(input.tool_response);
      const patch = failed ? { status: 'error' as const, error: message } : { status: 'ok' as const, result: message };
      const known = id ? this.open.get(id) : undefined;
      if (known) {
        this.open.delete(id!);
        this.events.update(known.eventId, { ...patch, durationMs: this.clock() - known.started });
      } else {
        // No PreToolUse seen (panel restarted, or only Post hooks configured): log it as finished.
        this.events.add({ agent: agentName(input.cwd), tool, input: summarizeInput(input.tool_input), ...patch });
      }
      return;
    }

    if (name === 'Stop' || name === 'SessionEnd') this.closeSession(session);
  }

  /** Rows of a session that never got a PostToolUse (interrupted or denied) stop showing as running. */
  private closeSession(session: string) {
    for (const [id, o] of this.open) {
      if (o.session !== session) continue;
      this.open.delete(id);
      this.events.update(o.eventId, { status: 'error', error: '끝나지 않고 멈췄어요', durationMs: this.clock() - o.started });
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
