import { useCallback, useEffect, useState } from 'react';
import { fetchStudy, setStudyBreak, setStudyGoal, studyAction, type StudyAction, type StudySummary } from './api';
import { useNow } from './useNow';
import { BREAK_AFTER_MS, useBreakNudge } from './BreakNudge';

export type LiveStudy = StudySummary & {
  busy: boolean;
  error: string | null;
  act: (a: StudyAction) => Promise<void>;
  /** Sets the daily goal in minutes, or clears it with null. */
  setGoal: (minutes: number | null) => Promise<void>;
  /** Sets the break nudge in minutes, or turns it off with 0. */
  setBreak: (minutes: number) => Promise<void>;
  /** Minutes without a pause when the break nudge should show (50, 100, …), else null. */
  breakNudge: number | null;
  /** Hides the break nudge until the next 50 minutes. Kept here so it survives the card unmounting on a tab switch. */
  dismissBreak: () => void;
};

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

  const send = useCallback(
    async (call: () => Promise<StudySummary>) => {
      setBusy(true);
      try {
        take(await call());
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [take],
  );
  const act = useCallback((a: StudyAction) => send(() => studyAction(a)), [send]);
  const setGoal = useCallback((minutes: number | null) => send(() => setStudyGoal(minutes)), [send]);
  const setBreak = useCallback((minutes: number) => send(() => setStudyBreak(minutes)), [send]);

  const running = data?.summary.state === 'running';
  const extra = data && running ? Math.max(0, now.getTime() - data.fetchedAt) : 0;
  const segmentMs = (data?.summary.segmentMs ?? 0) + extra;
  const breakMs = data?.summary.breakMs === undefined ? BREAK_AFTER_MS : data.summary.breakMs;
  const nudge = useBreakNudge(segmentMs, running, breakMs);

  if (!data) return error ? { ...EMPTY, busy, error, act, setGoal, setBreak, breakNudge: null, dismissBreak: nudge.dismiss } : null;
  const { summary } = data;
  const week = summary.week.map((d, i) => (i === summary.week.length - 1 ? { ...d, ms: d.ms + extra } : d));
  return {
    ...summary,
    runMs: summary.runMs + extra,
    segmentMs,
    todayMs: summary.todayMs + extra,
    week,
    busy,
    error,
    act,
    setGoal,
    setBreak,
    breakMs,
    breakNudge: nudge.minutes,
    dismissBreak: nudge.dismiss,
  };
}

const EMPTY: StudySummary = { state: 'idle', at: '', runMs: 0, todayMs: 0, week: [], ai: { todayMs: 0, sessions: 0 }, goalMs: null };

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

/** Like `duration`, but whole hours drop the "0분": "2시간", "1시간 30분", "45분". For goals. */
export function goalLabel(ms: number) {
  const m = Math.floor(ms / 60_000);
  return m >= 60 && m % 60 === 0 ? `${m / 60}시간` : duration(ms);
}
