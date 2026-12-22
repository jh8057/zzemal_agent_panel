import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { StudyState } from './api';

/** How long the orange takes to spread over the sheet, plus a little (matches `spread` in styles.css). */
export const SPREAD_MS = 900;

/**
 * True for a moment after the timer goes from idle or paused to running, whoever started it.
 * Opening a screen while it already runs is not a start.
 */
export function useJustStarted(state: StudyState | undefined): boolean {
  const last = useRef(state);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    const before = last.current;
    last.current = state;
    if (state !== 'running') setStarted(false);
    else if (before !== undefined && before !== 'running') setStarted(true);
  }, [state]);
  useEffect(() => {
    if (!started) return;
    const t = setTimeout(() => setStarted(false), SPREAD_MS);
    return () => clearTimeout(t);
  }, [started]);
  return started;
}

const PIECES = Array.from({ length: 12 }, (_, k) => {
  const angle = (k / 12) * 2 * Math.PI;
  const far = 44 + (k % 3) * 18;
  return { '--dx': `${Math.round(Math.cos(angle) * far)}px`, '--dy': `${Math.round(Math.sin(angle) * far)}px` } as CSSProperties;
});

/** Small squares flying out of a cell that was just stamped. Plays once, moves only by transform. */
export function StampPieces() {
  return (
    <span className="pieces" aria-hidden="true">
      {PIECES.map((style, k) => (
        <i key={k} style={style} />
      ))}
    </span>
  );
}
