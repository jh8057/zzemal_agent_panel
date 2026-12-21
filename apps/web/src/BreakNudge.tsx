import { useCallback, useEffect, useState } from 'react';

/** Continuous study after which the timer card suggests a break. */
export const BREAK_AFTER_MS = 50 * 60_000;

/**
 * Break nudge: once the timer has run `BREAK_AFTER_MS` without a pause, `minutes` is how long it has run
 * (50, 100, …). "계속할게요" hides it until the next 50 minutes; a pause or stop resets it.
 */
export function useBreakNudge(segmentMs: number, running: boolean): { minutes: number | null; dismiss: () => void } {
  const level = running ? Math.floor(segmentMs / BREAK_AFTER_MS) : 0;
  const [dismissed, setDismissed] = useState(0);

  useEffect(() => {
    if (level === 0) setDismissed(0);
  }, [level]);

  const dismiss = useCallback(() => setDismissed(level), [level]);
  return { minutes: level > dismissed ? level * (BREAK_AFTER_MS / 60_000) : null, dismiss };
}
