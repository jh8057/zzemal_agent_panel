import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudyHistory, TagTotal } from './api';
import { App } from './App';
import { HistoryTab } from './HistoryTab';
import { apiFetch, FakeEventSource, study } from './test-utils';
import { reportRange, summarizeWeek, vsWeekBefore } from './WeekReport';

const MIN = 60_000;

/** 7 to 20 December 2026, minutes per day. */
function twoWeeks(minutes: number[], over: Partial<StudyHistory> = {}): StudyHistory {
  const tags = (i: number, ms: number): TagTotal[] => (ms ? [{ tag: i === 8 ? '개발' : '글쓰기', ms }] : []);
  return {
    from: '2026-12-07',
    to: '2026-12-20',
    days: minutes.map((m, i) => ({
      date: `2026-12-${String(7 + i).padStart(2, '0')}`,
      ms: m * MIN,
      tags: tags(i, m * MIN),
      runs: [],
      ai: { ms: 0, sessions: 0, declared: [] },
    })),
    streak: { current: 0, longest: 0 },
    goalMs: 120 * MIN,
    ...over,
  };
}
const WEEKS = twoWeeks([60, 0, 0, 0, 0, 0, 0, 120, 30, 0, 150, 0, 0, 60]);

/** The API on a given server day. */
const serve = (today: string, history: StudyHistory = WEEKS) =>
  vi.fn(async (url: string) => {
    if (url === '/api/study/history?from=2026-12-07&to=2026-12-20') return new Response(JSON.stringify(history));
    if (url.startsWith('/api/study/history')) return new Response(JSON.stringify({ ...history, days: history.days.slice(0, 1) }));
    if (url === '/api/study') return new Response(JSON.stringify({ ...study, week: [{ date: today, ms: 0 }] }));
    return apiFetch(url);
  });

describe('last week\'s report', () => {
  beforeEach(() => vi.stubGlobal('EventSource', FakeEventSource));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('covers Monday to Sunday before this week, and the week before that', () => {
    const weeks = { from: '2026-12-07', to: '2026-12-20' };
    expect(reportRange('2026-12-21')).toEqual(weeks); // Monday
    expect(reportRange('2026-12-27')).toEqual(weeks); // Sunday
    expect(reportRange('2026-12-28')).toEqual({ from: '2026-12-14', to: '2026-12-27' });
    expect(reportRange('2027-01-04')).toEqual({ from: '2026-12-21', to: '2027-01-03' });
  });

  it('sums the week, its goal days and its tags, leaving the week before out', () => {
    expect(summarizeWeek(WEEKS)).toMatchObject({
      from: '2026-12-14',
      to: '2026-12-20',
      ms: 360 * MIN,
      previousMs: 60 * MIN,
      studied: 4,
      goalDays: 2,
      tags: [{ tag: '글쓰기', ms: 330 * MIN }, { tag: '개발', ms: 30 * MIN }],
    });
    expect(summarizeWeek({ ...WEEKS, goalMs: undefined })).toMatchObject({ goalMs: null, goalDays: 0 });
  });

  it('compares with the week before only when it had 순공', () => {
    expect(vsWeekBefore(90 * MIN, 0)).toBeNull();
    expect(vsWeekBefore(90 * MIN, 60 * MIN)).toBe('그 전주보다 30분 더');
    expect(vsWeekBefore(60 * MIN, 130 * MIN)).toBe('그 전주보다 1시간 10분 덜');
    expect(vsWeekBefore(60 * MIN, 60 * MIN)).toBe('그 전주와 비슷해요');
  });

  it('shows one line on the Dashboard on Monday, which opens the report', async () => {
    vi.stubGlobal('fetch', serve('2026-12-21'));
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /지난주 순공 6시간 0분 · 목표 2일 달성/ }));
    expect(screen.getByRole('heading', { name: '기록' })).toBeInTheDocument();
    const report = await screen.findByRole('region', { name: '지난주 리포트' });
    expect(await within(report).findByText('그 전주보다 5시간 0분 더')).toBeInTheDocument();

    // Coming back to 기록 later starts with the day again.
    await userEvent.click(screen.getByRole('tab', { name: '패널' }));
    await userEvent.click(screen.getByRole('tab', { name: '기록' }));
    expect(await screen.findByRole('region', { name: '하루 기록' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '지난주 리포트' })).not.toBeInTheDocument();
  });

  it('keeps the greeting on other days, and on a Monday after a week without 순공', async () => {
    for (const [today, history] of [['2026-12-22', WEEKS], ['2026-12-21', twoWeeks(Array(14).fill(0))]] as const) {
      const fetch = serve(today, history);
      vi.stubGlobal('fetch', fetch);
      const { container, unmount } = render(<App />);
      await screen.findByRole('region', { name: '스터디 메이트' });
      await act(async () => {});
      expect(container.querySelector('.clock-greeting')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /지난주 순공/ })).not.toBeInTheDocument();
      expect(fetch.mock.calls.some(([url]) => url.includes('to=2026-12-20'))).toBe(today === '2026-12-21');
      unmount();
    }
  });

  it('opens from the 기록 tab on any day, and closes', async () => {
    vi.stubGlobal('fetch', serve('2026-12-23'));
    render(<HistoryTab today={new Date(2026, 11, 23, 15)} />);
    await screen.findByRole('region', { name: '하루 기록' });
    await userEvent.click(screen.getByRole('button', { name: '지난주 리포트' }));
    const report = screen.getByRole('region', { name: '지난주 리포트' });
    const days = await within(report).findByRole('list', { name: '요일별 순공' });
    expect(within(days).getAllByRole('listitem').map((d) => d.getAttribute('aria-label'))).toEqual([
      '월 2시간 0분 목표 달성', '화 30분', '수 0분', '목 2시간 30분 목표 달성', '금 0분', '토 0분', '일 1시간 0분',
    ]);
    expect(report).toHaveTextContent('12월 14일 ~ 12월 20일');
    expect(report).toHaveTextContent('공부한 날4일 하루 평균 1시간 30분');
    expect(report).toHaveTextContent('목표 2시간 달성2일');
    expect(report).toHaveTextContent('글쓰기5시간 30분개발30분');
    await userEvent.click(within(report).getByRole('button', { name: '닫기' }));
    expect(screen.getByRole('region', { name: '하루 기록' })).toBeInTheDocument();
  });

  it('says so when last week has no 순공 or cannot load', async () => {
    vi.stubGlobal('fetch', serve('2026-12-23', twoWeeks(Array(14).fill(0))));
    const { unmount } = render(<HistoryTab report today={new Date(2026, 11, 23)} />);
    expect(await screen.findByText('지난주에는 순공 기록이 없어요.')).toBeInTheDocument();
    unmount();
    vi.stubGlobal('fetch', serve('2026-12-23', { ...WEEKS, days: [] }));
    render(<HistoryTab report today={new Date(2026, 11, 23)} />);
    expect(await screen.findByText('지난주 기록을 못 불러왔어요')).toBeInTheDocument();
  });
});
