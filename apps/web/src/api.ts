export type PanelButton = { id: string; label: string; tool: string; icon?: string; risky?: boolean };
export type NeedsConfirm = { needsConfirm: true; buttonId: string; message: string };
export type ResultCard = { title: string; status: 'ok' | 'error'; lines: string[] };
export type ActionResult = { buttonId: string; tool: string; card: ResultCard; durationMs: number };

export async function fetchPanel(): Promise<PanelButton[]> {
  const res = await fetch('/api/panel');
  if (!res.ok) throw new Error(`패널 설정을 못 불러왔어요 (${res.status})`);
  const body = (await res.json().catch(() => null)) as { buttons?: unknown } | null;
  if (!Array.isArray(body?.buttons)) throw new Error('패널 설정 형식이 잘못됐어요');
  return body.buttons as PanelButton[];
}

/**
 * Runs a button. Error responses that carry a card are returned as results, not thrown.
 * A risky tool answers with `needsConfirm` until it is called again with `confirm`.
 */
export async function runAction(id: string, confirm = false): Promise<ActionResult | NeedsConfirm> {
  const res = await fetch(`/api/actions/${encodeURIComponent(id)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(confirm ? { confirm: true } : {}),
  });
  const body = (await res.json().catch(() => null)) as (Partial<ActionResult> & Partial<NeedsConfirm>) | null;
  if (body?.needsConfirm) return body as NeedsConfirm;
  if (body?.card) return body as ActionResult;
  throw new Error(`실행에 실패했어요 (${res.status})`);
}

export type EventStatus = 'running' | 'waiting_approval' | 'ok' | 'warn' | 'error';
/** `tool` step, the person's `prompt`, Claude's `reply` at the end of a turn, or a `notice` ("needs you"). */
export type EventKind = 'tool' | 'prompt' | 'reply' | 'notice';
export type ActivityEvent = {
  id: number;
  time: string;
  agent: string;
  tool: string;
  input: string;
  status: EventStatus;
  result?: string;
  error?: string;
  durationMs?: number;
  /** Missing on rows from older servers: treat as `tool`. */
  kind?: EventKind;
  session?: string;
  /** Raw input (e.g. the shell command) when `input` describes it in words. */
  detail?: string;
};

export type CardLevel = 'info' | 'ok' | 'warn' | 'error';
export type AgentCard = { id: number; time: string; agent: string; title: string; lines: string[]; level: CardLevel };

export async function decideApproval(id: number, decision: 'allow' | 'reject'): Promise<void> {
  const res = await fetch(`/api/approvals/${id}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ decision }),
  });
  if (!res.ok) throw new Error(res.status === 404 ? '이미 처리된 요청이에요' : `처리하지 못했어요 (${res.status})`);
}

/** 순공 on one activity tag; `tag` null is time without one. */
export type TagTotal = { tag: string | null; ms: number };

export type StudyState = 'idle' | 'running' | 'paused';
export type StudySummary = {
  state: StudyState;
  at: string;
  runMs: number;
  /** Time since the timer last started or resumed; missing from older servers. */
  segmentMs?: number;
  todayMs: number;
  week: { date: string; ms: number }[];
  /** `open` is missing from older servers. */
  ai: { todayMs: number; sessions: number; open?: number };
  /** Daily 순공 goal, null when none; missing from older servers. */
  goalMs?: number | null;
  /** Break nudge after this much study without a pause, null when off; missing from older servers (then 50 minutes). */
  breakMs?: number | null;
  /** Activity tag picked now, the tags to pick from, and today's 순공 by tag; missing from older servers. */
  tag?: string | null;
  tags?: string[];
  todayTags?: TagTotal[];
};
export type StudyAction = 'start' | 'pause' | 'stop';

const parseStudy = async (res: Response): Promise<StudySummary> => {
  const body = (await res.json().catch(() => null)) as StudySummary | null;
  if (!res.ok || !body || typeof body.state !== 'string' || !Array.isArray(body.week)) {
    throw new Error(`순공 타이머를 못 불러왔어요 (${res.status})`);
  }
  return body;
};

export async function fetchStudy(): Promise<StudySummary> {
  return parseStudy(await fetch('/api/study'));
}

export async function studyAction(action: StudyAction): Promise<StudySummary> {
  return parseStudy(await fetch(`/api/study/${action}`, { method: 'POST' }));
}

/** Sets the daily 순공 goal in minutes, or clears it with null. */
export async function setStudyGoal(minutes: number | null): Promise<StudySummary> {
  return parseStudy(
    await fetch('/api/study/goal', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ minutes }) }),
  );
}

/** Sets the break nudge in minutes (15 to 180), or turns it off with 0. */
export async function setStudyBreak(minutes: number): Promise<StudySummary> {
  return parseStudy(
    await fetch('/api/study/break', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ minutes }) }),
  );
}

const tagCall = async (path: string, method: string, payload: unknown): Promise<StudySummary> => {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  if (!res.ok) throw await responseError(res, '태그를 바꾸지 못했어요');
  return parseStudy(res);
};
/** Picks the activity tag the timer counts toward, or none with null. */
export const pickStudyTag = (tag: string | null) => tagCall('/api/study/tag', 'PUT', { tag });
export const addStudyTag = (name: string) => tagCall('/api/study/tags', 'POST', { name });
/** Takes a tag off the list; recorded time keeps it. */
export const removeStudyTag = (name: string) => tagCall('/api/study/tags', 'DELETE', { name });

/** Sends the pairing code once; the server answers with a session cookie. */
export async function pair(code: string): Promise<void> {
  const res = await fetch('/api/pair', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (res.ok) return;
  if (res.status === 403) throw new Error('코드가 맞지 않아요');
  if (res.status === 429) throw new Error('여러 번 틀려서 1분 동안 잠겼어요');
  throw new Error(`연결하지 못했어요 (${res.status})`);
}

export type HistorySession = { id: string; agent: string; title: string; started: string; ended: string | null; summary: string | null };
export type Span = { start: string; end: string };
export type HistoryDay = {
  date: string;
  /** When the day began on the server; missing from older servers, like `spans`. */
  start?: string;
  ms: number;
  /** By activity tag; missing from older servers, as on `runs`. */
  tags?: TagTotal[];
  runs: { start: string; end: string; ms: number; tags?: TagTotal[] }[];
  ai: { ms: number; sessions: number; declared: HistorySession[] };
  /** For the 10-minute day grid; missing from older servers. */
  spans?: { study: Span[]; ai: Span[] };
};
export type StudyHistory = {
  from: string;
  to: string;
  days: HistoryDay[];
  streak: { current: number; longest: number };
  /** This week (Monday to today) by activity tag; missing from older servers. */
  week?: { from: string; to: string; tags: TagTotal[] };
  /** The daily goal as set now; missing from older servers. */
  goalMs?: number | null;
};

/** Per-day 순공 and AI time, `from` and `to` as YYYY-MM-DD (inclusive). */
export async function fetchHistory(from: string, to: string): Promise<StudyHistory> {
  const res = await fetch(`/api/study/history?from=${from}&to=${to}`);
  const body = (await res.json().catch(() => null)) as StudyHistory | null;
  if (!res.ok || !Array.isArray(body?.days) || !body?.streak) throw new Error(`공부 기록을 못 불러왔어요 (${res.status})`);
  return body;
}

export type WorkLog = { from: string; to: string; aiMs: number; sessions: number; declared: number; studyMs: number; aiDays: number; markdown: string };

/** AI work log for a range as Markdown, `from` and `to` as YYYY-MM-DD (inclusive). */
export async function fetchWorkLog(from: string, to: string): Promise<WorkLog> {
  const res = await fetch(`/api/study/worklog?from=${from}&to=${to}`);
  const body = (await res.json().catch(() => null)) as WorkLog | null;
  if (!res.ok || typeof body?.markdown !== 'string') throw new Error(`AI 작업 기록을 못 불러왔어요 (${res.status})`);
  return body;
}

export type Prompt = { id: number; title: string; body: string; uses: number; lastUsed: string | null; created: string; updated: string };
/** `real: false`: nothing reached the Mac (demo, not a Mac, no pairing code), and `note` says why. */
export type PasteResult = { prompt: Prompt; real: boolean; note?: string };

const responseError = async (res: Response, what: string) => {
  const body = (await res.json().catch(() => null)) as { message?: string } | null;
  return new Error(body?.message ?? `${what} (${res.status})`);
};

export async function fetchPrompts(): Promise<Prompt[]> {
  const res = await fetch('/api/prompts');
  const body = (await res.json().catch(() => null)) as { prompts?: Prompt[] } | null;
  if (!res.ok || !Array.isArray(body?.prompts)) throw new Error(`프롬프트를 못 불러왔어요 (${res.status})`);
  return body.prompts;
}

/** Creates a prompt, or updates it when `id` is given. */
export async function savePrompt(p: { title: string; body: string }, id?: number): Promise<Prompt> {
  const res = await fetch(id === undefined ? '/api/prompts' : `/api/prompts/${id}`, {
    method: id === undefined ? 'POST' : 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(p),
  });
  if (!res.ok) throw await responseError(res, '저장하지 못했어요');
  return ((await res.json()) as { prompt: Prompt }).prompt;
}

export async function deletePrompt(id: number): Promise<void> {
  const res = await fetch(`/api/prompts/${id}`, { method: 'DELETE' });
  if (!res.ok) throw await responseError(res, '지우지 못했어요');
}

/** Pastes a saved prompt into the Mac's focused input box; `submit` also presses Enter. */
export async function pastePrompt(id: number, submit: boolean): Promise<PasteResult> {
  const res = await fetch(`/api/prompts/${id}/paste`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ submit }),
  });
  if (!res.ok) throw await responseError(res, '붙여넣지 못했어요');
  return (await res.json()) as PasteResult;
}

/** `done` today, `met` this week's target reached, `last` skipping today misses the target, `due` still to do. */
export type RoutineState = 'done' | 'met' | 'last' | 'due';
/** `perWeek` 7 is every day. `remindAt` is "HH:MM" or null. */
export type RoutineInput = { title: string; perWeek: number; remindAt: string | null };
export type Routine = RoutineInput & { id: number; state: RoutineState; count: number; days: { date: string; done: boolean }[] };
export type RoutineList = { today: string; routines: Routine[] };

/** Every routine route answers with the whole list. */
async function routineCall(path: string, what: string, method = 'GET', payload?: unknown): Promise<RoutineList> {
  const res = await fetch(`/api/routines${path}`, {
    method,
    ...(payload === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }),
  });
  if (!res.ok) throw await responseError(res, what);
  const body = (await res.json().catch(() => null)) as RoutineList | null;
  if (!Array.isArray(body?.routines)) throw new Error(`${what} (${res.status})`);
  return body;
}

export const fetchRoutines = () => routineCall('', '루틴을 못 불러왔어요');
/** Creates a routine, or updates it when `id` is given. */
export const saveRoutine = (r: RoutineInput, id?: number) =>
  routineCall(id === undefined ? '' : `/${id}`, '저장하지 못했어요', id === undefined ? 'POST' : 'PUT', r);
export const deleteRoutine = (id: number) => routineCall(`/${id}`, '지우지 못했어요', 'DELETE');
/** Marks a day (YYYY-MM-DD) done or not done. */
export const checkRoutine = (id: number, date: string, done: boolean) => routineCall(`/${id}/days/${date}`, '체크하지 못했어요', 'PUT', { done });

/** The Mac's output volume (0 to 100). `real: false`: nothing reached the Mac (demo, not a Mac, no pairing code), and `note` says why. */
export type MediaState = { volume: number | null; muted: boolean | null; real: boolean; note?: string };
export type MediaKey = 'play' | 'next' | 'previous';

export async function fetchMedia(): Promise<MediaState> {
  const res = await fetch('/api/media');
  if (!res.ok) throw await responseError(res, '음량을 못 불러왔어요');
  return (await res.json()) as MediaState;
}

/** `level` is a whole number from 0 to 100. */
export async function setVolume(level: number): Promise<MediaState> {
  const res = await fetch('/api/media/volume', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ level }),
  });
  if (!res.ok) throw await responseError(res, '음량을 바꾸지 못했어요');
  return (await res.json()) as MediaState;
}

/** Presses play / pause, next or previous track on the Mac. */
export async function pressMedia(key: MediaKey): Promise<MediaState> {
  const res = await fetch(`/api/media/${key}`, { method: 'POST' });
  if (!res.ok) throw await responseError(res, '누르지 못했어요');
  return (await res.json()) as MediaState;
}
