import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { apiFetch, ev, FakeEventSource, study } from './test-utils';

describe('App', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(apiFetch));
    vi.stubGlobal('EventSource', FakeEventSource);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts on the dashboard tab and switches tabs', async () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: '대시보드' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: '패널' }));
    expect(screen.getByRole('heading', { name: '패널' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '패널' })).toHaveAttribute('aria-selected', 'true');
  });

  it('fills the day grid on the dashboard from today\'s history', async () => {
    const d = new Date();
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const spans = { study: [{ start: start.toISOString(), end: new Date(start.getTime() + 20 * 60_000).toISOString() }], ai: [] };
    const history = { days: [{ date, ms: 20 * 60_000, runs: [], ai: { ms: 0, sessions: 0, declared: [] }, spans }], streak: { current: 1, longest: 1 } };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === `/api/study/history?from=${date}&to=${date}` ? new Response(JSON.stringify(history)) : apiFetch(url))));
    render(<App />);
    const grid = await screen.findByRole('region', { name: '오늘 하루' });
    expect(grid.querySelectorAll('.cell-study')).toHaveLength(2);
  });

  it('shows the running timer in the rail on other screens, and opens the panel from it', async () => {
    const running = { ...study, state: 'running', runMs: 10 * 60_000 };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === '/api/study' ? new Response(JSON.stringify(running)) : apiFetch(url))));
    render(<App />);
    await userEvent.click(screen.getByRole('tab', { name: '프롬프트' }));
    await userEvent.click(await screen.findByRole('button', { name: /순공 중 0:10:0/ }));
    expect(screen.getByRole('heading', { name: '패널' })).toBeInTheDocument();
  });

  it('keeps the break nudge dismissed after leaving the panel tab and coming back', async () => {
    const running = { ...study, state: 'running', runMs: 60 * 60_000, segmentMs: 55 * 60_000 };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.startsWith('/api/study') ? new Response(JSON.stringify(running)) : apiFetch(url))));
    render(<App />);
    await userEvent.click(screen.getByRole('tab', { name: '패널' }));
    await screen.findByRole('region', { name: '쉬는 시간 알림' });
    await userEvent.click(screen.getByRole('button', { name: '계속할게요' }));
    expect(screen.queryByRole('region', { name: '쉬는 시간 알림' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: '활동' }));
    await userEvent.click(screen.getByRole('tab', { name: '패널' }));
    expect(screen.getByRole('heading', { name: '패널' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '쉬는 시간 알림' })).not.toBeInTheDocument();
  });

  it('shows the server as connected when health is ok', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('서버 연결됨'));
  });

  it('shows the server as offline when health fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    render(<App />);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('서버 연결 안 됨'));
  });

  it('returns to the dashboard after the idle time, and a touch restarts the wait', () => {
    vi.useFakeTimers();
    render(<App idleMs={1000} />);
    fireEvent.click(screen.getByRole('tab', { name: '활동' }));
    act(() => vi.advanceTimersByTime(800));
    fireEvent.pointerDown(window);
    act(() => vi.advanceTimersByTime(800));
    expect(screen.getByRole('heading', { name: '활동' })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByRole('heading', { name: '대시보드' })).toBeInTheDocument();
  });

  it('returns to the dashboard again after an approval jump while nobody is touching it', () => {
    vi.useFakeTimers();
    render(<App idleMs={1000} />);
    const source = FakeEventSource.last!;
    source.emit('snapshot', []);
    act(() => vi.advanceTimersByTime(1500)); // first idle period has already passed
    source.emit('event', ev(7, { status: 'waiting_approval' }));
    expect(screen.getByRole('heading', { name: '활동' })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1100));
    expect(screen.getByRole('heading', { name: '대시보드' })).toBeInTheDocument();
  });

  it('shows agent cards on top of any tab, closes them on tap and after a while', () => {
    vi.useFakeTimers();
    render(<App />);
    const source = FakeEventSource.last!;
    const card = (id: number, title: string) => ({ id, time: '2026-12-15T00:00:00Z', agent: 'builder', title, lines: ['24개 통과'], level: 'ok' });
    source.emit('card', card(1, '빌드 끝'));
    source.emit('card', card(2, '점심'));
    expect(screen.getByRole('button', { name: '카드 빌드 끝' })).toHaveTextContent('24개 통과');
    fireEvent.click(screen.getByRole('button', { name: '카드 점심' }));
    expect(screen.queryByRole('button', { name: '카드 점심' })).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(61_000));
    expect(screen.queryByRole('button', { name: '카드 빌드 끝' })).not.toBeInTheDocument();
  });

  it('jumps to a new approval request from any tab', () => {
    render(<App />);
    const source = FakeEventSource.last!;
    source.emit('snapshot', [ev(1, { status: 'waiting_approval' })]);
    // Approvals already waiting at connect time do not pull the screen away.
    expect(screen.getByRole('heading', { name: '대시보드' })).toBeInTheDocument();
    source.emit('event', ev(2, { tool: 'lamp.set_color', status: 'waiting_approval' }));
    expect(screen.getByRole('heading', { name: '활동' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: '승인 요청 lamp.set_color' })).toHaveClass('focused');
  });
});
