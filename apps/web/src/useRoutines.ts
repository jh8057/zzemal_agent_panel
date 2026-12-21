import { useCallback, useEffect, useRef, useState } from 'react';
import { checkRoutine, deleteRoutine, fetchRoutines, saveRoutine, type Routine, type RoutineInput, type RoutineList } from './api';

export type LiveRoutines = {
  /** Null until the first load. */
  list: RoutineList | null;
  busy: boolean;
  error: string | null;
  /** Marks a day done or not done. */
  check: (id: number, date: string, done: boolean) => Promise<boolean>;
  /** Adds a routine, or changes the one with `id`. Resolves to false when it failed (see `error`). */
  save: (r: RoutineInput, id?: number) => Promise<boolean>;
  remove: (id: number) => Promise<boolean>;
};

/** Weekly routines from the server, reloaded every `refreshMs` so a new day or week shows up by itself. */
export function useRoutines(refreshMs = 60_000): LiveRoutines {
  const [list, setList] = useState<RoutineList | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Counts changes, so a reload that started before one cannot put the old list back. */
  const changes = useRef(0);

  useEffect(() => {
    let alive = true;
    const load = () => {
      const seen = changes.current;
      fetchRoutines()
        .then((l) => {
          if (!alive || seen !== changes.current) return;
          setList(l);
          setError(null);
        })
        .catch((err: Error) => alive && seen === changes.current && setError(err.message));
    };
    load();
    const t = setInterval(load, refreshMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [refreshMs]);

  const send = useCallback(async (call: () => Promise<RoutineList>) => {
    changes.current++;
    setBusy(true);
    try {
      setList(await call());
      setError(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      changes.current++;
      setBusy(false);
    }
  }, []);

  const check = useCallback((id: number, date: string, done: boolean) => send(() => checkRoutine(id, date, done)), [send]);
  const save = useCallback((r: RoutineInput, id?: number) => send(() => saveRoutine(r, id)), [send]);
  const remove = useCallback((id: number) => send(() => deleteRoutine(id)), [send]);
  return { list, busy, error, check, save, remove };
}

/** True once the reminder time has passed today and the routine still needs doing this week. */
export function isCalling(r: Routine, now: Date) {
  if (r.remindAt === null || r.state === 'done' || r.state === 'met') return false;
  const [h, m] = r.remindAt.split(':').map(Number) as [number, number];
  return now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
}
