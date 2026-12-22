import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HistoryDay } from './api';
import { cover, DayGrid } from './DayGrid';

const at = (h: number, m: number) => new Date(2026, 11, 16, h, m);
const span = (h1: number, m1: number, h2: number, m2: number) => ({ start: at(h1, m1).toISOString(), end: at(h2, m2).toISOString() });
const day: HistoryDay = {
  date: '2026-12-16',
  start: at(0, 0).toISOString(),
  ms: 35 * 60_000,
  runs: [],
  ai: { ms: 10 * 60_000, sessions: 1, declared: [] },
  spans: { study: [span(9, 0, 9, 35)], ai: [span(9, 55, 10, 5)] },
};

describe('DayGrid', () => {
  it('works out which part of a ten-minute cell was covered', () => {
    expect(cover([span(9, 0, 9, 35)], at(9, 30).getTime())).toEqual([0, 0.5]);
    expect(cover([span(9, 0, 9, 35)], at(9, 40).getTime())).toBeNull();
    // Two short stretches in one cell read as one mark.
    expect(cover([span(9, 1, 9, 2), span(9, 6, 9, 8)], at(9, 0).getTime())).toEqual([0.1, 0.8]);
  });

  it('colours the study cells, underlines AI time across an hour, and outlines the current cell', () => {
    const { container } = render(<DayGrid day={day} title="오늘 하루" now={at(10, 12).getTime()} />);
    expect(screen.getByRole('region', { name: '오늘 하루' })).toBeInTheDocument();
    expect(container.querySelectorAll('.cell')).toHaveLength(144);
    expect(container.querySelectorAll('.cell-study')).toHaveLength(4);
    expect(container.querySelectorAll('.cell-ai')).toHaveLength(2);
    const cells = [...container.querySelectorAll('.cell')];
    expect(cells.findIndex((c) => c.classList.contains('now'))).toBe(10 * 6 + 1);
  });

  it('places spans by the server\'s midnight when this device is in another time zone', () => {
    // The server's day began 9 hours before this device's.
    const start = new Date(at(0, 0).getTime() - 9 * 3600_000).toISOString();
    const { container } = render(<DayGrid day={{ ...day, start, spans: { study: [span(9, 0, 9, 10)], ai: [] } }} title="오늘 하루" />);
    const cells = [...container.querySelectorAll('.cell')];
    expect(cells.findIndex((c) => c.querySelector('.cell-study'))).toBe(18 * 6);
  });

  it('stays away when the server is too old to send spans', () => {
    const { container } = render(<DayGrid day={{ ...day, spans: undefined }} title="오늘 하루" />);
    expect(container).toBeEmptyDOMElement();
  });
});
