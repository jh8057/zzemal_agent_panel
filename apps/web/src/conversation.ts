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
