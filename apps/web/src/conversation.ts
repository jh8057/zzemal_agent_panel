import type { ActivityEvent } from './api';

/**
 * Activity rows → conversations. A turn is one request and what followed it: the person's prompt,
 * the steps (tool calls and notices) and Claude's answer. Rows from agents without a session
 * (panel buttons, fake agents) are grouped per agent, with a new turn after a quiet gap.
 */
export type Turn = {
  key: string;
  /** Session id, or `agent:<name>` for agents without sessions. */
  group: string;
  agent: string;
  prompt?: ActivityEvent;
  /** Oldest first. */
  steps: ActivityEvent[];
  reply?: ActivityEvent;
  /** Newest row id in the turn, for ordering. */
  lastId: number;
  lastTime: string;
};

export type TurnState = 'working' | 'waiting' | 'done' | 'failed' | 'idle';

export type SessionSummary = {
  group: string;
  agent: string;
  state: TurnState;
  /** The turn the summary describes: the group's newest. */
  turn: Turn;
  /** Most recent step, for "now doing". */
  current?: ActivityEvent;
  /** Steps in the turn. */
  stepCount: number;
};

/** Rows of an agent without sessions that are further apart than this start a new turn. */
const GAP_MS = 10 * 60_000;
/** A turn with no step running and no answer, quiet for this long, counts as idle rather than working. */
export const IDLE_AFTER_MS = 3 * 60_000;
/** A step still "running" after this long is not believed: its result never came (matches the server's sweep). */
export const STALE_MS = 30 * 60_000;
/** Groups quiet for longer than this leave the session strip (they stay in the feed). */
export const RECENT_MS = 12 * 60 * 60_000;

const kindOf = (e: ActivityEvent) => e.kind ?? 'tool';
const groupOf = (e: ActivityEvent) => (e.session ? e.session : `agent:${e.agent}`);

/** Turns, newest first. `events` may come in any order. */
export function buildTurns(events: ActivityEvent[]): Turn[] {
  const chronological = [...events].sort((a, b) => a.id - b.id);
  const open = new Map<string, Turn>();
  const turns: Turn[] = [];

  const start = (e: ActivityEvent): Turn => {
    const t: Turn = { key: `t${e.id}`, group: groupOf(e), agent: e.agent, steps: [], lastId: e.id, lastTime: e.time };
    turns.push(t);
    open.set(t.group, t);
    return t;
  };

  for (const e of chronological) {
    const group = groupOf(e);
    const kind = kindOf(e);
    let turn = open.get(group);
    if (turn && !e.session && Date.parse(e.time) - Date.parse(turn.lastTime) > GAP_MS) turn = undefined;

    if (kind === 'prompt') {
      turn = start(e);
      turn.prompt = e;
    } else {
      turn ??= start(e);
      if (kind === 'reply') {
        turn.reply = e;
        open.delete(group); // what comes next belongs to a new turn
      } else {
        turn.steps.push(e);
      }
    }
    turn.agent = e.agent;
    turn.lastId = e.id;
    turn.lastTime = e.time;
  }
  return turns.sort((a, b) => b.lastId - a.lastId);
}

export function turnState(turn: Turn, now: number): TurnState {
  if (turn.steps.some((s) => s.status === 'waiting_approval')) return 'waiting';
  if (turn.reply) return 'done';
  const last = turn.steps[turn.steps.length - 1];
  if (last && kindOf(last) === 'notice') return 'waiting';
  const quiet = now - Date.parse(turn.lastTime);
  if (turn.steps.some((s) => s.status === 'running')) return quiet > STALE_MS ? 'idle' : 'working';
  if (last?.status === 'error' && !turn.prompt) return 'failed';
  return quiet > IDLE_AFTER_MS ? 'idle' : 'working';
}

/** One summary per group from its newest turn, newest first; groups quiet for over 12 hours are left out. */
export function summarizeSessions(turns: Turn[], now: number, limit = 6): SessionSummary[] {
  const seen = new Set<string>();
  const out: SessionSummary[] = [];
  for (const turn of turns) {
    if (seen.has(turn.group)) continue;
    seen.add(turn.group);
    if (now - Date.parse(turn.lastTime) > RECENT_MS && turnState(turn, now) !== 'waiting') continue;
    const tools = turn.steps.filter((s) => kindOf(s) === 'tool');
    out.push({
      group: turn.group,
      agent: turn.agent,
      state: turnState(turn, now),
      turn,
      current: turn.steps[turn.steps.length - 1],
      stepCount: tools.length,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** "claude · my-app" → { who: "claude", project: "my-app" }. */
export function splitAgent(agent: string): { who: string; project?: string } {
  const [who, ...rest] = agent.split(' · ');
  return rest.length ? { who: who!, project: rest.join(' · ') } : { who: agent };
}

/** What kind of work a tool call is, for the turn summary. */
export type WorkKind = 'edit' | 'explore' | 'command' | 'web' | 'agent' | 'external' | 'other';

export const WORK_LABEL: Record<WorkKind, string> = {
  edit: '수정',
  explore: '탐색',
  command: '명령',
  web: '웹',
  agent: '하위 작업',
  external: '외부 도구',
  other: '기타',
};

// apply_patch is how Codex edits files.
const EDIT = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'apply_patch']);
const EXPLORE = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead']);

export function workKind(tool: string): WorkKind {
  if (EDIT.has(tool)) return 'edit';
  if (EXPLORE.has(tool)) return 'explore';
  if (tool === 'Bash' || tool === 'BashOutput' || tool === 'KillShell') return 'command';
  if (tool === 'WebSearch' || tool === 'WebFetch') return 'web';
  if (tool === 'Agent' || tool === 'Task' || tool === 'spawn_agent') return 'agent';
  if (tool.startsWith('mcp__') || tool.includes('.') || tool.includes('/')) return 'external';
  return 'other';
}

const baseName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? p;
const looksLikePath = (s: string) => /[\\/]/.test(s) && !/\s/.test(s.trim());

/**
 * A step in words. Rows logged before the server described steps carry the raw command or path:
 * those become a phrase ("명령 실행", "App.tsx 고치기") and the raw text is only shown on request.
 */
export function stepTitle(e: ActivityEvent): string {
  if ((e.kind ?? 'tool') !== 'tool' || e.detail) return e.input;
  const kind = workKind(e.tool);
  if (kind === 'command') return '명령 실행';
  if (looksLikePath(e.input)) return `${baseName(e.input)} ${kind === 'edit' ? '고치기' : '읽기'}`;
  return e.input || e.tool;
}

/** The raw command or path behind a step, if it differs from the title. */
export function stepRaw(e: ActivityEvent): string | undefined {
  if (e.detail) return e.detail;
  return stepTitle(e) !== e.input ? e.input : undefined;
}

export type Digest = {
  /** Files edited or written, in order, without repeats. */
  files: string[];
  counts: { kind: WorkKind; n: number }[];
  /** Steps that really failed (not a plain non-zero exit). */
  problems: ActivityEvent[];
  /** From the first row to the answer, or to now while it is still going. */
  elapsedMs: number;
};

/** The turn in a few facts. */
export function digest(turn: Turn, now: number): Digest {
  const files: string[] = [];
  const counts = new Map<WorkKind, number>();
  for (const s of turn.steps) {
    if ((s.kind ?? 'tool') !== 'tool') continue;
    const kind = workKind(s.tool);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    if (kind === 'edit') {
      const path = s.detail ?? s.input;
      const name = looksLikePath(path) ? baseName(path) : path.replace(/ (고치기|쓰기|다루기)$/, '');
      if (name && !files.includes(name)) files.push(name);
    }
  }
  const first = turn.prompt?.time ?? turn.steps[0]?.time ?? turn.lastTime;
  const end = turn.reply ? Date.parse(turn.reply.time) : turnState(turn, now) === 'working' ? now : Date.parse(turn.lastTime);
  const order: WorkKind[] = ['edit', 'command', 'explore', 'web', 'agent', 'external', 'other'];
  return {
    files,
    counts: order.filter((k) => counts.has(k)).map((kind) => ({ kind, n: counts.get(kind)! })),
    problems: turn.steps.filter((s) => s.status === 'error'),
    elapsedMs: Math.max(0, end - Date.parse(first)),
  };
}

export function elapsed(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m}분 ${s % 60}초` : `${m}분`;
  return `${Math.floor(m / 60)}시간 ${m % 60}분`;
}
