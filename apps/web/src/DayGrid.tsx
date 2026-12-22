import { StampPieces } from './Effects';
import { memo, type CSSProperties } from 'react';
import type { HistoryDay, Span } from './api';

const CELL_MS = 10 * 60_000;

/** The part of a 10-minute cell that `spans` cover, from the first to the last covered moment, as 0 to 1; null when none. */
export function cover(spans: Span[], from: number): [number, number] | null {
  let a = Infinity;
  let b = -Infinity;
  for (const s of spans) {
    const start = Math.max(Date.parse(s.start), from);
    const end = Math.min(Date.parse(s.end), from + CELL_MS);
    if (end <= start) continue;
    a = Math.min(a, start);
    b = Math.max(b, end);
  }
  return b > a ? [(a - from) / CELL_MS, (b - from) / CELL_MS] : null;
}

const mark = (c: [number, number]) => ({ '--a': `${c[0] * 100}%`, '--b': `${(1 - c[1]) * 100}%` }) as CSSProperties;

/**
 * A day as a ten-minute planner: one column per hour, six cells of ten minutes from top to bottom.
 * 순공 colours the cell, an open AI session underlines it. `now` outlines the current cell, and `stamp` plays the ten-minute stamp on it.
 */
export const DayGrid = memo(function DayGrid({ day, title, now, stamp = false }: { day: HistoryDay; title: string; now?: number; stamp?: boolean }) {
  if (!day.spans || !day.start) return null;
  const { study, ai } = day.spans;
  // Hours are the server's, counted from its midnight, whatever time zone this device is in.
  const midnight = Date.parse(day.start);
  return (
    <section className="day-grid" aria-label={title}>
      <header className="day-grid-head">
        <h2>{title}</h2>
        <span className="key key-study">순공</span>
        <span className="key key-ai">AI 세션</span>
      </header>
      <div className="hours" aria-hidden="true">
        {Array.from({ length: 24 }, (_, h) => {
          const hour = midnight + h * 6 * CELL_MS;
          const current = now !== undefined && now >= hour && now < hour + 6 * CELL_MS;
          return (
            <div key={h} className={current ? 'hour current' : 'hour'}>
              <span className="hour-label">{h}</span>
              {Array.from({ length: 6 }, (_, i) => {
                const from = hour + i * CELL_MS;
                const s = cover(study, from);
                const a = cover(ai, from);
                const isNow = now !== undefined && now >= from && now < from + CELL_MS;
                return (
                  <span key={i} className={`cell${isNow ? ' now' : ''}${isNow && stamp ? ' stamp' : ''}`}>
                    {s && <i className="cell-study" style={mark(s)} />}
                    {a && <i className="cell-ai" style={mark(a)} />}
                    {isNow && stamp && <StampPieces />}
                  </span>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
});
