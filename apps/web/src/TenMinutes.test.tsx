import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TenMinuteBlocks, useTenMinuteMark } from './TenMinutes';

const MIN = 60_000;

describe('TenMinuteBlocks', () => {
  it('fills one block per 10 minutes and shows the one being filled while running', () => {
    const { container, rerender } = render(<TenMinuteBlocks ms={25 * MIN} live label="이번 회차" />);
    expect(screen.getByRole('img', { name: '이번 회차 10분 블록 2개' })).toBeInTheDocument();
    expect(container.querySelectorAll('.ten-block')).toHaveLength(3);
    expect(container.querySelectorAll('.ten-block.full')).toHaveLength(2);
    expect((container.querySelectorAll('.ten-block')[2] as HTMLElement).style.getPropertyValue('--fill')).toBe('50%');

    rerender(<TenMinuteBlocks ms={30 * MIN} label="09:00 회차" />);
    expect(container.querySelectorAll('.ten-block')).toHaveLength(3);
    expect(container.querySelectorAll('.ten-block.full')).toHaveLength(3);
  });

  it('sums up long runs', () => {
    const { container } = render(<TenMinuteBlocks ms={250 * MIN} label="긴 회차" />);
    expect(container.querySelectorAll('.ten-block')).toHaveLength(18);
    expect(screen.getByText('+7')).toBeInTheDocument();
  });
});

describe('useTenMinuteMark', () => {
  afterEach(() => vi.useRealTimers());

  it('marks each 10 minutes reached while running, for a few seconds', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ ms, running }) => useTenMinuteMark(ms, running), {
      initialProps: { ms: 9 * MIN, running: true },
    });
    expect(result.current).toBeNull();
    rerender({ ms: 10 * MIN, running: true });
    expect(result.current).toBe(10);
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(result.current).toBeNull();
    rerender({ ms: 20 * MIN + 5000, running: true });
    expect(result.current).toBe(20);
  });

  it('clears a mark at once on pause or stop, and waits for loaded data before setting the baseline', () => {
    const { result, rerender } = renderHook(({ ms, running }: { ms: number | null; running: boolean }) => useTenMinuteMark(ms, running), {
      initialProps: { ms: 9 * MIN, running: true } as { ms: number | null; running: boolean },
    });
    rerender({ ms: 10 * MIN, running: true });
    expect(result.current).toBe(10);
    rerender({ ms: 10 * MIN, running: false });
    expect(result.current).toBeNull();
    rerender({ ms: 0, running: false });
    rerender({ ms: 1000, running: true });
    expect(result.current).toBeNull();

    // Not loaded yet, then a run that is already 45 minutes in: no "40분 달성".
    const late = renderHook(({ ms, running }: { ms: number | null; running: boolean }) => useTenMinuteMark(ms, running), {
      initialProps: { ms: null, running: false } as { ms: number | null; running: boolean },
    });
    late.rerender({ ms: 45 * MIN, running: true });
    expect(late.result.current).toBeNull();
  });

  it('shows nothing when opened mid-run, or while paused, or after a stop', () => {
    const { result, rerender } = renderHook(({ ms, running }) => useTenMinuteMark(ms, running), {
      initialProps: { ms: 45 * MIN, running: true },
    });
    expect(result.current).toBeNull();
    rerender({ ms: 45 * MIN, running: false });
    rerender({ ms: 0, running: false });
    rerender({ ms: 5 * MIN, running: true });
    expect(result.current).toBeNull();
  });
});
