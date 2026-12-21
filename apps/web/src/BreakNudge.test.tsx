import { render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BREAK_AFTER_MS, useBreakNudge } from './BreakNudge';
import { StudyCard } from './StudyCard';
import { useStudy } from './useStudy';
import { study as idle } from './test-utils';

const MIN = 60_000;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

function Card() {
  return <StudyCard study={useStudy()} />;
}

describe('break nudge', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('appears at 50 minutes without a pause, hides on 계속할게요 until 100, and resets after a pause', () => {
    const { result, rerender } = renderHook(({ ms, running }) => useBreakNudge(ms, running), { initialProps: { ms: 49 * MIN, running: true } });
    expect(result.current.minutes).toBeNull();
    rerender({ ms: BREAK_AFTER_MS, running: true });
    expect(result.current.minutes).toBe(50);
    act(() => result.current.dismiss());
    rerender({ ms: 80 * MIN, running: true });
    expect(result.current.minutes).toBeNull();
    rerender({ ms: 100 * MIN, running: true });
    expect(result.current.minutes).toBe(100);
    rerender({ ms: 100 * MIN, running: false });
    expect(result.current.minutes).toBeNull();
    // A new stretch after the pause gets its own nudge at 50 again.
    rerender({ ms: 0, running: true });
    rerender({ ms: 50 * MIN, running: true });
    expect(result.current.minutes).toBe(50);
  });

  it('shows on the timer card as the clock passes 50 minutes, and 쉬기 pauses the timer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const posts: string[] = [];
    let state = { ...idle, state: 'running', runMs: 70 * MIN - 2000, segmentMs: 50 * MIN - 2000 };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push(url);
        state = { ...state, state: 'paused', segmentMs: 0 };
      }
      return json(state);
    }));
    render(<Card />);
    await screen.findByRole('region', { name: '순공 타이머' });
    expect(screen.queryByRole('region', { name: '쉬는 시간 알림' })).not.toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    const nudge = screen.getByRole('region', { name: '쉬는 시간 알림' });
    expect(nudge).toHaveTextContent('50분 쉬지 않고 공부했어요');
    vi.useRealTimers();
    await userEvent.click(screen.getByRole('button', { name: '쉬기' }));
    expect(posts).toEqual(['/api/study/pause']);
    expect(screen.queryByRole('region', { name: '쉬는 시간 알림' })).not.toBeInTheDocument();
  });

  it('does not show for a long run that was paused recently', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...idle, state: 'running', runMs: 90 * MIN, segmentMs: 20 * MIN })));
    render(<Card />);
    await screen.findByRole('region', { name: '순공 타이머' });
    expect(screen.queryByRole('region', { name: '쉬는 시간 알림' })).not.toBeInTheDocument();
  });
});
