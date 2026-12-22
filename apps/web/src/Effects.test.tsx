import { act, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudyState } from './api';
import { DashboardTab } from './DashboardTab';
import { SPREAD_MS, useJustStarted } from './Effects';
import { TenMinuteBlocks } from './TenMinutes';
import type { LiveStudy } from './useStudy';
import { study } from './test-utils';

const MIN = 60_000;

describe('effects', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('plays the start once, when the timer goes to running', () => {
    const { result, rerender } = renderHook(({ s }: { s: StudyState | undefined }) => useJustStarted(s), { initialProps: { s: undefined as StudyState | undefined } });
    rerender({ s: 'idle' });
    expect(result.current).toBe(false);
    rerender({ s: 'running' });
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(SPREAD_MS));
    expect(result.current).toBe(false);
    rerender({ s: 'paused' });
    rerender({ s: 'running' });
    expect(result.current).toBe(true);
    rerender({ s: 'paused' });
    expect(result.current).toBe(false);
  });

  it('does not play it when a screen opens on a timer that already runs', () => {
    const { result, rerender } = renderHook(({ s }: { s: StudyState | undefined }) => useJustStarted(s), { initialProps: { s: undefined as StudyState | undefined } });
    rerender({ s: 'running' });
    expect(result.current).toBe(false);
  });

  it('stamps only the newest full block', () => {
    const { container, rerender } = render(<TenMinuteBlocks ms={20 * MIN} live stamp label="회차" />);
    const blocks = [...container.querySelectorAll('.ten-block')];
    expect(blocks.map((b) => b.classList.contains('stamp'))).toEqual([false, true, false]);
    rerender(<TenMinuteBlocks ms={20 * MIN} live label="회차" />);
    expect(container.querySelector('.stamp, .pieces')).toBeNull();
  });

  it('stamps the +N counter once the run is longer than the blocks drawn', () => {
    const { container, rerender } = render(<TenMinuteBlocks ms={180 * MIN} live stamp label="회차" />);
    expect(container.querySelectorAll('.ten-block.stamp')).toHaveLength(1);
    expect(container.querySelector('.ten-more.stamp')).toBeNull();
    rerender(<TenMinuteBlocks ms={190 * MIN} live stamp label="회차" />);
    expect(container.querySelector('.ten-block.stamp')).toBeNull();
    expect(container.querySelector('.ten-more.stamp')).toHaveTextContent('+2');
  });

  it('stamps the current cell on the dashboard as ten minutes are reached, then clears it', () => {
    vi.setSystemTime(new Date(2026, 11, 15, 9, 34));
    const day = {
      date: '2026-12-15',
      start: new Date(2026, 11, 15).toISOString(),
      ms: 0,
      runs: [],
      ai: { ms: 0, sessions: 0, declared: [] },
      spans: { study: [], ai: [] },
    };
    const running = (runMs: number) => ({ ...study, state: 'running', runMs, breakNudge: null, error: null }) as unknown as LiveStudy;
    const { container, rerender, getByText } = render(<DashboardTab study={running(10 * MIN - 1000)} today={day} />);
    expect(container.querySelector('.cell.stamp')).toBeNull();
    rerender(<DashboardTab study={running(10 * MIN)} today={day} />);
    expect(getByText('10분 달성')).toBeInTheDocument();
    expect(container.querySelectorAll('.cell.stamp.now')).toHaveLength(1);
    act(() => vi.advanceTimersByTime(4000));
    expect(container.querySelector('.stamp, .pieces')).toBeNull();
  });
});
