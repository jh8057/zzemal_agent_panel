import { StampPieces } from './Effects';
import { useEffect, useRef, useState } from 'react';

export const BLOCK_MS = 10 * 60_000;
/** Blocks drawn before the rest are summed up as "+N". */
export const MAX_BLOCKS = 18;

/** One block per 10 minutes of `ms`: full ones filled, the current one partly. `stamp` plays the stamp on the newest full one. */
export function TenMinuteBlocks({ ms, live = false, stamp = false, label }: { ms: number; live?: boolean; stamp?: boolean; label: string }) {
  const full = Math.floor(ms / BLOCK_MS);
  const part = (ms % BLOCK_MS) / BLOCK_MS;
  // While running, always show the block being filled; a finished run shows only what it reached.
  const count = Math.min(MAX_BLOCKS, full + (live || part > 0 ? 1 : 0));
  const more = full + (live || part > 0 ? 1 : 0) - count;
  return (
    <span className={`ten-blocks${live ? ' live' : ''}`} role="img" aria-label={`${label} 10분 블록 ${full}개`}>
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={`ten-block${i < full ? ' full' : ''}${stamp && i === full - 1 ? ' stamp' : ''}`}
          style={i === full ? { ['--fill' as string]: `${Math.round(part * 100)}%` } : undefined}
        >
          {stamp && i === full - 1 && <StampPieces />}
        </span>
      ))}
      {more > 0 && (
        // Past the last drawn block the counter stands in for the newest one.
        <span className={stamp && full > count ? 'ten-more stamp' : 'ten-more'}>
          +{more}
          {stamp && full > count && <StampPieces />}
        </span>
      )}
    </span>
  );
}

/**
 * Minutes of the 10-minute mark just reached while running (10, 20, 30…), for a few seconds, else null.
 * `ms` is null until the timer has loaded. The first loaded value sets the baseline, so opening the tab
 * mid-run shows no mark; leaving the running state clears any mark at once.
 */
export function useTenMinuteMark(ms: number | null, running: boolean, showMs = 4000): number | null {
  const last = useRef<number | null>(null);
  const [mark, setMark] = useState<number | null>(null);
  const blocks = ms === null ? null : Math.floor(ms / BLOCK_MS);

  useEffect(() => {
    if (blocks === null) return;
    if (!running) {
      last.current = blocks;
      setMark(null);
      return;
    }
    if (last.current !== null && blocks > last.current && blocks > 0) setMark(blocks * 10);
    last.current = blocks;
  }, [blocks, running]);

  useEffect(() => {
    if (mark === null) return;
    const t = setTimeout(() => setMark(null), showMs);
    return () => clearTimeout(t);
  }, [mark, showMs]);

  return running ? mark : null;
}
