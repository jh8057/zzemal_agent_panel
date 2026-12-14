export type PanelButton = { id: string; label: string; tool: string; icon?: string };
export type ResultCard = { title: string; status: 'ok' | 'error'; lines: string[] };
export type ActionResult = { buttonId: string; tool: string; card: ResultCard; durationMs: number };

export async function fetchPanel(): Promise<PanelButton[]> {
  const res = await fetch('/api/panel');
  if (!res.ok) throw new Error(`패널 설정을 못 불러왔어요 (${res.status})`);
  const body = (await res.json().catch(() => null)) as { buttons?: unknown } | null;
  if (!Array.isArray(body?.buttons)) throw new Error('패널 설정 형식이 잘못됐어요');
  return body.buttons as PanelButton[];
}

/** Runs a button. Error responses that carry a card are returned as results, not thrown. */
export async function runAction(id: string): Promise<ActionResult> {
  const res = await fetch(`/api/actions/${encodeURIComponent(id)}`, { method: 'POST' });
  const body = (await res.json().catch(() => null)) as Partial<ActionResult> | null;
  if (body?.card) return body as ActionResult;
  throw new Error(`실행에 실패했어요 (${res.status})`);
}

export type EventStatus = 'running' | 'waiting_approval' | 'ok' | 'error';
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
