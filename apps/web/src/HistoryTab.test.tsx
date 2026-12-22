import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HistoryTab, level } from './HistoryTab';
import type { StudyHistory } from './api';

const MIN = 60_000;
const iso = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();

function month(y: number, m: number, fill: (date: string, day: number) => Partial<StudyHistory['days'][number]> = () => ({})): StudyHistory {
  const last = new Date(y, m + 1, 0).getDate();
  const key = (d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return {
    from: key(1),
    to: key(last),
    days: Array.from({ length: last }, (_, i) => ({ date: key(i + 1), ms: 0, runs: [], ai: { ms: 0, sessions: 0, declared: [] }, ...fill(key(i + 1), i + 1) })),
    streak: { current: 2, longest: 5 },
  };
}

describe('HistoryTab', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the month, the streak and the selected day with runs and AI sessions', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      const dec = url.includes('2026-12-01');
      const body = dec
        ? month(2026, 11, (_, d) =>
            d === 19
              ? {
                  ms: 90 * MIN,
                  runs: [{ start: iso(19, 9), end: iso(19, 10, 30), ms: 90 * MIN }],
                  ai: { ms: 60 * MIN, sessions: 1, declared: [{ id: 'cc', agent: 'claude', title: 'README 정리', started: iso(19, 11), ended: iso(19, 12), summary: '스크린샷 추가' }] },
                }
              : d === 18
                ? { ms: 150 * MIN, runs: [{ start: iso(18, 20), end: iso(18, 22, 30), ms: 150 * MIN }] }
                : {},
          )
        : month(2026, 10);
      return new Response(JSON.stringify(body), { status: 200 });
    }));
    render(<HistoryTab today={new Date(2026, 11, 19, 15)} />);

    expect(await screen.findByRole('heading', { name: '2026년 12월' })).toBeInTheDocument();
    const stats = await screen.findByLabelText('이번 달 요약');
    expect(stats).toHaveTextContent('이번 달 순공4시간 0분');
    expect(stats).toHaveTextContent('공부한 날2일 하루 평균 2시간 0분');
    expect(stats).toHaveTextContent('연속2일 최장 5일');
    expect(urls[0]).toBe('/api/study/history?from=2026-12-01&to=2026-12-31');

    const detail = screen.getByRole('region', { name: '하루 기록' });
    expect(detail).toHaveTextContent('순공 1시간 30분 · AI 세션 1시간 0분 (1회)');
    expect(within(detail).getByRole('list', { name: '순공 회차' })).toHaveTextContent('09:00–10:30');
    expect(within(detail).getByRole('list', { name: 'AI 세션' })).toHaveTextContent('README 정리claude · 11:00–12:00스크린샷 추가');

    const day18 = screen.getByRole('gridcell', { name: '18일 2시간 30분' });
    expect(day18).toHaveClass('lv-4');
    await userEvent.click(day18);
    expect(screen.getByRole('region', { name: '하루 기록' })).toHaveTextContent('20:00–22:30');

    await userEvent.click(screen.getByRole('button', { name: '이전 달' }));
    expect(await screen.findByRole('heading', { name: '2026년 11월' })).toBeInTheDocument();
    expect(urls.at(-1)).toBe('/api/study/history?from=2026-11-01&to=2026-11-30');
    expect(await screen.findByText('이날은 기록이 없어요.')).toBeInTheDocument();
  });

  it('marks days that reached the daily goal and counts them', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      const body = { ...month(2026, 11, (_, d) => ({ ms: d === 17 ? 130 * MIN : d === 18 ? 60 * MIN : d === 19 ? 120 * MIN : 0 })), goalMs: 120 * MIN };
      return new Response(JSON.stringify(body), { status: 200 });
    }));
    render(<HistoryTab today={new Date(2026, 11, 19, 15)} />);
    const stats = await screen.findByLabelText('이번 달 요약');
    expect(stats).toHaveTextContent('목표 2시간 달성2일');
    expect(screen.getByRole('gridcell', { name: '17일 2시간 10분 목표 달성' })).toHaveClass('goal-met');
    expect(screen.getByRole('gridcell', { name: '19일 2시간 0분 목표 달성' })).toHaveClass('goal-met');
    expect(screen.getByRole('gridcell', { name: '18일 1시간 0분' })).not.toHaveClass('goal-met');
  });

  it('shows no goal marks when no goal is set', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(month(2026, 11, (_, d) => ({ ms: d === 17 ? 300 * MIN : 0 }))), { status: 200 })));
    render(<HistoryTab today={new Date(2026, 11, 19, 15)} />);
    const stats = await screen.findByLabelText('이번 달 요약');
    expect(stats).not.toHaveTextContent('목표');
    expect(screen.getByRole('gridcell', { name: '17일 5시간 0분' })).not.toHaveClass('goal-met');
  });

  it('shows time by activity tag for the week, the month, the day and each run', async () => {
    const tags = [{ tag: '개발', ms: 60 * MIN }, { tag: null, ms: 30 * MIN }];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const dec = url.includes('2026-12-01');
      const body = {
        ...month(2026, dec ? 11 : 10, (_, d) =>
          dec && d === 19
            ? { ms: 90 * MIN, tags, runs: [{ start: iso(19, 9), end: iso(19, 10, 30), ms: 90 * MIN, tags }] }
            : dec && d === 2
              ? { ms: 120 * MIN, tags: [{ tag: '글쓰기', ms: 120 * MIN }] }
              : {},
        ),
        week: { from: '2026-12-14', to: '2026-12-19', tags },
      };
      return new Response(JSON.stringify(body), { status: 200 });
    }));
    render(<HistoryTab today={new Date(2026, 11, 19, 15)} />);
    expect(await screen.findByRole('region', { name: '이번 주 활동' })).toHaveTextContent('개발1시간 0분태그 없음30분');
    expect(screen.getByRole('region', { name: '12월 활동' })).toHaveTextContent('글쓰기2시간 0분개발1시간 0분태그 없음30분');
    const detail = screen.getByRole('region', { name: '하루 기록' });
    expect(detail).toHaveTextContent('개발 1시간 0분 · 태그 없음 30분');
    expect(within(detail).getByRole('list', { name: '순공 회차' })).toHaveTextContent('09:00–10:30개발');

    // This week belongs to the current month only.
    await userEvent.click(screen.getByRole('button', { name: '이전 달' }));
    expect(await screen.findByText('이날은 기록이 없어요.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '이번 주 활동' })).not.toBeInTheDocument();
  });

  it('leaves out the daily average in a month without study', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(month(2026, 11)), { status: 200 })));
    render(<HistoryTab today={new Date(2026, 11, 19, 15)} />);
    const stats = await screen.findByLabelText('이번 달 요약');
    expect(stats).toHaveTextContent('공부한 날0일');
    expect(stats).not.toHaveTextContent('평균');
  });

  it('says so when history cannot load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    render(<HistoryTab today={new Date(2026, 11, 19)} />);
    expect(await screen.findByText('공부 기록을 못 불러왔어요 (500)')).toBeInTheDocument();
  });

  it('shades by study time', () => {
    expect([0, 10, 45, 90, 150].map((m) => level(m * MIN))).toEqual([0, 1, 2, 3, 4]);
  });
});
