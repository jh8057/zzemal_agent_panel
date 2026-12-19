import { useCallback, useEffect, useState } from 'react';
import { fetchStudy, studyAction, type StudyAction, type StudySummary } from './api';
import { useNow } from './useNow';

export type LiveStudy = StudySummary & { busy: boolean; error: string | null; act: (a: StudyAction) => Promise<void> };

/**
 * The 순공 timer and today's AI session time. Refreshes every `refreshMs`, and while running
 * keeps counting on the iPad between refreshes so the clock ticks every second.
 * A new `refreshKey` loads it again right away (e.g. when an agent changed the timer).
 */
export function useStudy(refreshMs = 30_000, refreshKey?: unknown): LiveStudy | null {
  const [data, setData] = useState<{ summary: StudySummary; fetchedAt: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(1000);

  const take = useCallback((summary: StudySummary) => {
    setData({ summary, fetchedAt: Date.now() });
    setError(null);
  }, []);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchStudy()
        .then((s) => alive && take(s))
        .catch((err: Error) => alive && setError(err.message));
    load();
    const t = setInterval(load, refreshMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [refreshMs, take, refreshKey]);

  const act = useCallback(
    async (a: StudyAction) => {
      setBusy(true);
      try {
        take(await studyAction(a));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [take],
  );

  if (!data) return error ? { ...EMPTY, busy, error, act } : null;
  const { summary, fetchedAt } = data;
  const extra = summary.state === 'running' ? Math.max(0, now.getTime() - fetchedAt) : 0;
  const week = summary.week.map((d, i) => (i === summary.week.length - 1 ? { ...d, ms: d.ms + extra } : d));
  return { ...summary, runMs: summary.runMs + extra, todayMs: summary.todayMs + extra, week, busy, error, act };
}

const EMPTY: StudySummary = { state: 'idle', at: '', runMs: 0, todayMs: 0, week: [], ai: { todayMs: 0, sessions: 0 } };

const two = (n: number) => String(n).padStart(2, '0');

/** 1:02:03 style, for the running clock. */
export function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** "2시간 5분" / "12분" / "0분", for totals. */
export function duration(ms: number) {
  const m = Math.floor(ms / 60_000);
  const h = Math.floor(m / 60);
  return h ? `${h}시간 ${m % 60}분` : `${m}분`;
}
