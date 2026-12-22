import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudyHistory } from './api';
import { treeDays, TreeTab } from './TreeTab';
import type { TreeEvents } from './treeScene';
import type { LiveStudy } from './useStudy';

// jsdom has no WebGL, so the scene is a stand-in that records what the tab asks of it.
const { createTree, tree } = vi.hoisted(() => {
  const tree = { set: vi.fn(), replay: vi.fn(), stop: vi.fn(), destroy: vi.fn() };
  return { tree, createTree: vi.fn() };
});
vi.mock('./treeScene', () => ({ createTree }));

const MIN = 60_000;
/** `at` is a month's first day; each test uses its own month because the tab remembers what it showed. */
function month(at: string, minutes: Record<number, number>): StudyHistory {
  const [y, m] = at.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const days = Array.from({ length: last }, (_, i) => ({
    date: `${at.slice(0, 8)}${String(i + 1).padStart(2, '0')}`,
    ms: (minutes[i + 1] ?? 0) * MIN,
    runs: [],
    ai: { ms: 0, sessions: 0, declared: [] },
  }));
  return { from: at, to: days.at(-1)!.date, days, streak: { current: 0, longest: 0 } };
}
const study = (today: string, todayMin: number, goalMin: number | null = 120) =>
  ({ state: 'running', todayMs: todayMin * MIN, goalMs: goalMin === null ? null : goalMin * MIN, week: [{ date: today, ms: todayMin * MIN }] }) as unknown as LiveStudy;
const serve = (months: Record<string, StudyHistory>) =>
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const from = new URL(url, 'http://x').searchParams.get('from')!;
    return months[from] ? new Response(JSON.stringify(months[from])) : new Response('{}', { status: 500 });
  }));

describe('TreeTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createTree.mockResolvedValue(tree);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows the month so far, with today from the running timer', async () => {
    serve({ '2026-12-01': month('2026-12-01', { 1: 120, 2: 60, 3: 30 }) });
    render(<TreeTab study={study('2026-12-03', 45)} />);
    expect(await screen.findByLabelText('이달의 나무')).toHaveTextContent('3시간 45분감 1개');
    await waitFor(() => expect(createTree).toHaveBeenCalledTimes(1));
    const [, , data] = createTree.mock.calls[0];
    expect(data).toEqual({ goal: 120, days: [{ date: '2026-12-01', minutes: 120 }, { date: '2026-12-02', minutes: 60 }, { date: '2026-12-03', minutes: 45 }] });
    const events = createTree.mock.calls[0][4] as TreeEvents;
    expect(events.label(data.days[0])).toBe('12월 1일 · 2시간 0분');
  });

  it('wakes the tree every ten minutes and at the goal, not every second', async () => {
    serve({ '2026-10-01': month('2026-10-01', {}) });
    const { rerender } = render(<TreeTab study={study('2026-10-01', 111)} />);
    await waitFor(() => expect(tree.set).toHaveBeenCalledTimes(1));
    rerender(<TreeTab study={study('2026-10-01', 111.5)} />);
    rerender(<TreeTab study={study('2026-10-01', 119)} />);
    expect(tree.set).toHaveBeenCalledTimes(1);
    rerender(<TreeTab study={study('2026-10-01', 120)} />);
    expect(tree.set).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('이달의 나무')).toHaveTextContent('감 1개');
  });

  it('grows from what it showed last time', async () => {
    serve({ '2026-08-01': month('2026-08-01', {}) });
    const first = render(<TreeTab study={study('2026-08-01', 30)} />);
    await waitFor(() => expect(tree.set).toHaveBeenCalled());
    first.unmount();
    expect(tree.destroy).toHaveBeenCalledTimes(1);
    render(<TreeTab study={study('2026-08-01', 80)} />);
    await waitFor(() => expect(createTree).toHaveBeenCalledTimes(2));
    expect(createTree.mock.calls[1][3]).toBe(30);
  });

  it('opens earlier months, each with its own tree', async () => {
    serve({ '2026-06-01': month('2026-06-01', { 1: 20 }), '2026-05-01': month('2026-05-01', { 30: 200 }) });
    render(<TreeTab study={study('2026-06-01', 20)} />);
    await waitFor(() => expect(tree.set).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: '다음 달' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: '이전 달' }));
    expect(screen.getByRole('heading', { name: '2026년 5월' })).toBeInTheDocument();
    await waitFor(() => expect(tree.set).toHaveBeenCalledTimes(2));
    expect(tree.set.mock.calls[1][0].days).toHaveLength(31);
    // A given start means: jump to that month's tree instead of growing into it.
    expect(tree.set.mock.calls[1][1]).toBe(200);
    expect(createTree).toHaveBeenCalledTimes(1);
  });

  it('replays the month and can stop', async () => {
    serve({ '2026-04-01': month('2026-04-01', { 1: 120 }) });
    render(<TreeTab study={study('2026-04-02', 0)} />);
    const button = await screen.findByRole('button', { name: '처음부터 보기' });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    expect(tree.replay).toHaveBeenCalled();
    const events = createTree.mock.calls[0][4] as TreeEvents;
    act(() => events.onReplay({ minutes: 50, fruit: 0 }));
    expect(screen.getByLabelText('이달의 나무')).toHaveTextContent('50분감 0개');
    await userEvent.click(screen.getByRole('button', { name: '멈추기' }));
    expect(tree.stop).toHaveBeenCalled();
  });

  it('says what to do when there is no goal, no study, or no 3D', async () => {
    createTree.mockRejectedValue(new Error('no WebGL'));
    serve({ '2026-02-01': month('2026-02-01', {}) });
    render(<TreeTab study={study('2026-02-01', 0, null)} />);
    expect(await screen.findByText('3D 화면을 열지 못했어요. 새로고침해 주세요.')).toBeInTheDocument();
    expect(screen.getByLabelText('이달의 나무')).toHaveTextContent('하루 목표를 정하면 감이 열려요');
  });

  it('takes a cleared goal from the timer over the one loaded with the records', async () => {
    serve({ '2025-12-01': { ...month('2025-12-01', { 1: 120 }), goalMs: 120 * MIN } });
    const { rerender } = render(<TreeTab study={study('2025-12-02', 0)} />);
    expect(await screen.findByLabelText('이달의 나무')).toHaveTextContent('감 1개');
    rerender(<TreeTab study={study('2025-12-02', 0, null)} />);
    expect(screen.getByLabelText('이달의 나무')).toHaveTextContent('하루 목표를 정하면 감이 열려요');
  });

  it('says so when the records cannot load', async () => {
    serve({});
    render(<TreeTab study={study('2026-01-01', 0)} />);
    expect(await screen.findByText('공부 기록을 못 불러왔어요 (500)')).toBeInTheDocument();
  });

  it('leaves out days after today', () => {
    expect(treeDays(month('2026-12-01', { 5: 60 }), '2026-12-04')).toHaveLength(4);
  });
});
