import { useEffect, useState } from 'react';
import { fetchHistory, type HistoryDay } from './api';
import { dayKey } from './useNow';

/**
 * Today's history for the dashboard's day grid, reloaded every `refreshMs` and whenever `refreshKey` changes
 * (the timer started or stopped). Null until it loads; a failed reload keeps what was there.
 */
export function useToday(refreshKey?: unknown, refreshMs = 60_000): HistoryDay | null {
  const [day, setDay] = useState<HistoryDay | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => {
      const key = dayKey(new Date());
      fetchHistory(key, key)
        .then((h) => alive && setDay(h.days[0] ?? null))
        .catch(() => {});
    };
    load();
    const t = setInterval(load, refreshMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [refreshKey, refreshMs]);
  return day;
}
