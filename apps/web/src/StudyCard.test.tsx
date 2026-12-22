import { render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudyCard, StudyStrip, vsYesterday } from './StudyCard';
import { clock, duration, goalLabel, useStudy } from './useStudy';
import { study as idle } from './test-utils';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function Harness() {
  const s = useStudy();
  return (
    <>
      <StudyCard study={s} />
      <StudyStrip study={s} />
    </>
  );
}

describe('study mate', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('formats times', () => {
    expect(clock(0)).toBe('0:00:00');
    expect(clock(3723_000)).toBe('1:02:03');
    expect(duration(59_000)).toBe('0분');
    expect(duration(125 * 60_000)).toBe('2시간 5분');
    expect(goalLabel(120 * 60_000)).toBe('2시간');
    expect(goalLabel(90 * 60_000)).toBe('1시간 30분');
    expect(goalLabel(45 * 60_000)).toBe('45분');
  });

  it('starts, pauses and stops through the server', async () => {
    const posts: string[] = [];
    let state = idle;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push(url);
        const action = url.split('/').pop();
        state = { ...state, state: action === 'start' ? 'running' : action === 'pause' ? 'paused' : 'idle', runMs: action === 'stop' ? 0 : 5 * 60_000 };
      }
      return json(state);
    }));
    render(<Harness />);
    const card = await screen.findByRole('region', { name: '순공 타이머' });
    expect(card).toHaveTextContent('0:00:00');
    expect(card).toHaveTextContent('오늘 순공 45분');
    expect(card).toHaveTextContent('AI 세션 1시간 30분');
    expect(card).toHaveTextContent('어제 50분');
    expect(screen.queryByRole('button', { name: '정지' })).not.toBeInTheDocument();

    await userEvent.click(within(card).getByRole('button', { name: '시작' }));
    expect(await within(card).findByRole('button', { name: '일시정지' })).toBeInTheDocument();
    expect(card).toHaveClass('study-running');
    // The dashboard strip carries the same buttons.
    const strip = within(screen.getByRole('region', { name: '스터디 메이트' }));
    await userEvent.click(strip.getByRole('button', { name: '일시정지' }));
    expect(await within(card).findByRole('button', { name: '계속' })).toBeInTheDocument();
    await userEvent.click(strip.getByRole('button', { name: '정지' }));
    expect(await within(card).findByRole('button', { name: '시작' })).toBeInTheDocument();
    expect(posts).toEqual(['/api/study/start', '/api/study/pause', '/api/study/stop']);
  });

  it('keeps counting on the iPad while running', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...idle, state: 'running', runMs: 59_000 })));
    render(<Harness />);
    const card = await screen.findByRole('region', { name: '순공 타이머' });
    expect(card).toHaveTextContent('0:00:59');
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(card).toHaveTextContent(/0:01:0[2-3]/);
    expect(screen.getByRole('img', { name: '이번 회차 10분 블록 0개' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '스터디 메이트' })).toHaveTextContent('순공 중');
  });

  it('marks 10 minutes on the timer card when the run reaches it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...idle, state: 'running', runMs: 10 * 60_000 - 2000 })));
    render(<Harness />);
    await screen.findByRole('region', { name: '순공 타이머' });
    expect(screen.queryByText('10분 달성')).not.toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByRole('status')).toHaveTextContent('10분 달성');
    expect(screen.getByRole('img', { name: '이번 회차 10분 블록 1개' })).toBeInTheDocument();
  });

  it('shows no mark when the page loads during a run already past 10 minutes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...idle, state: 'running', runMs: 45 * 60_000 })));
    render(<Harness />);
    await screen.findByRole('img', { name: '이번 회차 10분 블록 4개' });
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.queryByText(/분 달성/)).not.toBeInTheDocument();
  });

  it('shows the dashboard strip with AI time and seven day bars', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(idle)));
    render(<Harness />);
    const strip = await screen.findByRole('region', { name: '스터디 메이트' });
    expect(strip).toHaveTextContent('오늘 순공45분');
    expect(strip).toHaveTextContent('AI 세션1시간 30분2회');
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
  });

  it('reloads right away when the refresh key changes (an agent changed the timer)', async () => {
    let state = idle;
    const fetchMock = vi.fn(async () => json(state));
    vi.stubGlobal('fetch', fetchMock);
    const { result, rerender } = renderHook(({ k }) => useStudy(60_000, k), { initialProps: { k: 1 } });
    await waitFor(() => expect(result.current?.state).toBe('idle'));
    state = { ...idle, state: 'running' };
    rerender({ k: 2 });
    await waitFor(() => expect(result.current?.state).toBe('running'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows AI sessions still open on the dashboard strip', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...idle, ai: { ...idle.ai, open: 1 } })));
    render(<Harness />);
    expect(await screen.findByRole('region', { name: '스터디 메이트' })).toHaveTextContent('2회 · 진행 중 1');
  });

  it('sets, shows and clears the daily goal', async () => {
    const puts: unknown[] = [];
    let state: typeof idle & { goalMs?: number | null } = idle;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        expect(url).toBe('/api/study/goal');
        const { minutes } = JSON.parse(String(init.body)) as { minutes: number | null };
        puts.push(minutes);
        state = { ...state, goalMs: minutes === null ? null : minutes * 60_000 };
      }
      return json(state);
    }));
    render(<Harness />);
    const card = await screen.findByRole('region', { name: '순공 타이머' });
    expect(within(card).queryByRole('progressbar')).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: '하루 목표' }), '60');
    const bar = await within(card).findByRole('progressbar', { name: '오늘 목표' });
    expect(bar).toHaveAttribute('aria-valuenow', '75');
    expect(card).toHaveTextContent('목표 1시간 · 75% · 남은 15분');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: '하루 목표' }), '');
    await waitFor(() => expect(screen.queryAllByRole('progressbar')).toHaveLength(0));
    expect(puts).toEqual([60, null]);
  });

  it('says 달성 once today reaches the goal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...idle, todayMs: 130 * 60_000, goalMs: 120 * 60_000 })));
    render(<Harness />);
    const card = await screen.findByRole('region', { name: '순공 타이머' });
    expect(within(card).getByRole('progressbar', { name: '오늘 목표' })).toHaveAttribute('aria-valuenow', '100');
    expect(card).toHaveTextContent('목표 2시간 달성');
    expect(screen.getByRole('region', { name: '스터디 메이트' })).toHaveTextContent('목표 2시간 달성');
  });

  it('shows goal progress on the dashboard strip only when a goal is set', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...idle, todayMs: 90 * 60_000, goalMs: 120 * 60_000 })));
    render(<Harness />);
    const strip = await screen.findByRole('region', { name: '스터디 메이트' });
    expect(within(strip).getByRole('progressbar', { name: '오늘 목표' })).toHaveAttribute('aria-valuenow', '75');
    expect(strip).toHaveTextContent('목표 2시간 · 75%');
  });

  it('leaves the goal off the dashboard strip when none is set', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(idle)));
    render(<Harness />);
    const strip = await screen.findByRole('region', { name: '스터디 메이트' });
    expect(within(strip).queryByRole('progressbar')).not.toBeInTheDocument();
    expect(strip).not.toHaveTextContent('목표');
  });

  it('shows an error when the timer cannot load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ nope: true }, 500)));
    render(<Harness />);
    expect(await screen.findByRole('alert')).toHaveTextContent('순공 타이머를 못 불러왔어요 (500)');
  });
});

describe('vsYesterday', () => {
  it('shows yesterday until today passes it, then how much more', () => {
    expect(vsYesterday(45 * 60_000, 50 * 60_000)).toBe('어제 50분');
    expect(vsYesterday(50 * 60_000, 50 * 60_000)).toBe('어제 50분');
    expect(vsYesterday(130 * 60_000, 50 * 60_000)).toBe('어제보다 1시간 20분 더');
  });

  it('says nothing when yesterday had no 순공', () => {
    expect(vsYesterday(45 * 60_000, 0)).toBeNull();
  });
});
