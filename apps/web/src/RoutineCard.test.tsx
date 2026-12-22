import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoutineCard, RoutineStrip } from './RoutineCard';
import { useRoutines, type LiveRoutines } from './useRoutines';
import type { Routine } from './api';

const TODAY = '2026-12-16'; // Wednesday
const routine = (over: Partial<Routine> = {}): Routine => ({
  id: 1,
  title: '홈트',
  perWeek: 2,
  remindAt: '19:00',
  state: 'due',
  count: 0,
  days: ['14', '15', '16', '17', '18', '19', '20'].map((d) => ({ date: `2026-12-${d}`, done: false })),
  ...over,
});
const live = (routines: Routine[], over: Partial<LiveRoutines> = {}): LiveRoutines => ({
  list: { today: TODAY, routines },
  busy: false,
  error: null,
  check: vi.fn(async () => true),
  save: vi.fn(async () => true),
  remove: vi.fn(async () => true),
  ...over,
});
const at = (h: number, m = 0) => new Date(2026, 11, 16, h, m);

describe('RoutineStrip', () => {
  it('asks for a routine only once its time has come, and checks it off with a tap', async () => {
    const r = live([routine()]);
    const { rerender } = render(<RoutineStrip routines={r} now={at(18, 59)} />);
    expect(screen.getByRole('button', { name: /홈트/ })).toHaveTextContent('이번 주 0/2');
    expect(screen.queryByText(/지금 할 시간/)).toBeNull();
    rerender(<RoutineStrip routines={r} now={at(19)} />);
    expect(screen.getByRole('button', { name: /홈트/ })).toHaveTextContent('지금 할 시간이에요');
    await userEvent.click(screen.getByRole('button', { name: /홈트/ }));
    expect(r.check).toHaveBeenCalledWith(1, TODAY, true);
  });

  it('goes quiet when done today and hides a routine whose week is met', () => {
    render(<RoutineStrip routines={live([routine({ state: 'done', count: 1 }), routine({ id: 2, title: '독서', state: 'met', count: 2 })])} now={at(22)} />);
    expect(screen.getByRole('button', { name: /홈트/ })).toHaveTextContent('오늘 완료');
    expect(screen.queryByText(/지금 할 시간/)).toBeNull();
    expect(screen.queryByText('독서')).toBeNull();
  });
});

describe('RoutineCard', () => {
  it('fills in a past day but not a future one', async () => {
    const r = live([routine({ state: 'last' })]);
    render(<RoutineCard routines={r} />);
    expect(screen.getByRole('listitem', { name: '홈트' })).toHaveTextContent('오늘은 꼭 해야 해요');
    await userEvent.click(screen.getByRole('button', { name: '홈트 월요일' }));
    expect(r.check).toHaveBeenCalledWith(1, '2026-12-14', true);
    expect(screen.getByRole('button', { name: '홈트 목요일' })).toBeDisabled();
  });

  it('adds a routine, keeping the form open when saving fails', async () => {
    const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<RoutineCard routines={live([], { save })} />);
    await userEvent.click(screen.getByRole('button', { name: /루틴 추가/ }));
    const form = screen.getByRole('form', { name: '새 루틴' });
    await userEvent.type(within(form).getByLabelText('이름'), '스트레칭');
    await userEvent.selectOptions(within(form).getByLabelText('횟수'), '주 3회');
    await userEvent.click(within(form).getByRole('button', { name: '저장' }));
    expect(save).toHaveBeenCalledWith({ title: '스트레칭', perWeek: 3, remindAt: null }, undefined);
    expect(screen.getByLabelText('이름')).toHaveValue('스트레칭');
    await userEvent.click(within(form).getByRole('button', { name: '저장' }));
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('asks once more before deleting', async () => {
    const r = live([routine()]);
    render(<RoutineCard routines={r} />);
    await userEvent.click(screen.getByRole('button', { name: '홈트 편집' }));
    await userEvent.click(screen.getByRole('button', { name: '지우기' }));
    expect(r.remove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '기록까지 지우기' }));
    expect(r.remove).toHaveBeenCalledWith(1);
  });
});

describe('useRoutines', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows what the server stored after a check, and the reason when one fails', async () => {
    let fail = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (fail) return new Response(JSON.stringify({ message: '최근 7일만 체크할 수 있어요' }), { status: 400 });
        const done = init?.method === 'PUT';
        return new Response(JSON.stringify({ today: TODAY, routines: [routine(done ? { state: 'done', count: 1 } : {})] }));
      }),
    );
    const Host = () => <RoutineStrip routines={useRoutines()} now={at(12)} />;
    render(<Host />);
    await userEvent.click(await screen.findByRole('button', { name: /홈트/ }));
    expect(screen.getByRole('button', { name: /홈트/ })).toHaveAttribute('aria-pressed', 'true');
    fail = true;
    await userEvent.click(screen.getByRole('button', { name: /홈트/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('최근 7일만');
  });
});
