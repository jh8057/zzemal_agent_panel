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

export type Dashboard = {
  schedule: { time: string; title: string }[];
  builds: { name: string; status: 'ok' | 'error'; duration: string; finishedAt: string }[];
  records: { count: number; topTag: string; last: string };
};

export async function fetchDashboard(): Promise<Dashboard> {
  const res = await fetch('/api/dashboard');
  const body = (await res.json().catch(() => null)) as Dashboard | null;
  if (!res.ok || !Array.isArray(body?.schedule) || !Array.isArray(body?.builds) || !body?.records) {
    throw new Error('대시보드 데이터를 못 불러왔어요');
  }
  return body;
}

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

export type StudyState = 'idle' | 'running' | 'paused';
export type StudySummary = {
  state: StudyState;
  at: string;
  runMs: number;
  todayMs: number;
  week: { date: string; ms: number }[];
  ai: { todayMs: number; sessions: number };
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
