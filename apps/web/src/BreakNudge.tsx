import { useCallback, useEffect, useState } from 'react';

/** Default continuous study after which the timer card suggests a break (the server's default too). */
export const BREAK_AFTER_MS = 50 * 60_000;

/** Choices on the timer card, in minutes; 0 turns the nudge off. */
export const BREAK_CHOICES = [0, 25, 50, 90];

/**
 * Break nudge: once the timer has run `afterMs` without a pause, `minutes` is how long it has run
 * (50, 100, …). "계속할게요" hides it until the next stretch; a pause or stop resets it. `afterMs` null turns it off.
 */
export function useBreakNudge(
  segmentMs: number,
  running: boolean,
  afterMs: number | null = BREAK_AFTER_MS,
): { minutes: number | null; dismiss: () => void } {
  const level = running && afterMs ? Math.floor(segmentMs / afterMs) : 0;
  // Elapsed time of the reminder the user dismissed (ms), not its level, so changing the interval
  // mid-stretch neither re-shows an old reminder nor hides later ones.
  const dueMs = afterMs ? level * afterMs : 0;
  const [dismissedMs, setDismissedMs] = useState(0);

  useEffect(() => {
    if (level === 0) setDismissedMs(0);
  }, [level]);

  const dismiss = useCallback(() => setDismissedMs(dueMs), [dueMs]);
  return { minutes: level > 0 && dueMs > dismissedMs ? Math.round(dueMs / 60_000) : null, dismiss };
}
