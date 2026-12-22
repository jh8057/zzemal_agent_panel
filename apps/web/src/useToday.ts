import { useEffect, useState } from 'react';
import { fetchHistory, type HistoryDay } from './api';

/**
 * Today's history for the dashboard's day grid, reloaded every `refreshMs` and whenever `refreshKey` changes
 * (the timer started or stopped). `date` is the server's today, which can differ from this device's. Null until it loads; a failed reload keeps what was there.
 */
export function useToday(date: string | undefined, refreshKey?: unknown, refreshMs = 60_000): HistoryDay | null {
  const [day, setDay] = useState<HistoryDay | null>(null);
  useEffect(() => {
    if (!date) return;
    let alive = true;
    const load = () => {
      fetchHistory(date, date)
        .then((h) => alive && setDay(h.days[0] ?? null))
        .catch(() => {});
    };
    load();
    const t = setInterval(load, refreshMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [date, refreshKey, refreshMs]);
  return day;
}
