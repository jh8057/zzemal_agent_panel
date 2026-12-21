import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HistoryTab } from './HistoryTab';
import { WorkLogPanel, workLogRanges } from './WorkLogPanel';

const MD = '# AI 작업 기록 (2026-12-01 ~ 2026-12-19)\n\n- AI 세션 1시간 0분 · 1회 · 1일\n';
const log = { from: '2026-12-01', to: '2026-12-19', aiMs: 3600_000, sessions: 1, declared: 1, studyMs: 0, aiDays: 1, markdown: MD };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('WorkLogPanel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  });

  it('shows the Markdown, copies it and offers it as a .md file', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (urls.push(url), json(log))));
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<WorkLogPanel ranges={[{ label: '12월', from: '2026-12-01', to: '2026-12-19' }]} onClose={() => {}} />);

    expect(await screen.findByRole('textbox', { name: '마크다운' })).toHaveValue(MD);
    expect(urls).toEqual(['/api/study/worklog?from=2026-12-01&to=2026-12-19']);
    await userEvent.click(screen.getByRole('button', { name: '복사' }));
    expect(writeText).toHaveBeenCalledWith(MD);
    expect(screen.getByRole('status')).toHaveTextContent('복사했어요');
    const save = screen.getByRole('link', { name: '파일로 저장' });
    expect(save).toHaveAttribute('download', 'ai-work-2026-12-01-2026-12-19.md');
    expect(decodeURIComponent(save.getAttribute('href')!.split(',')[1])).toBe(MD);
  });

  it('selects the text for a manual copy when there is no clipboard (plain http)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(log)));
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    render(<WorkLogPanel ranges={[{ label: '12월', from: '2026-12-01', to: '2026-12-19' }]} onClose={() => {}} />);
    const text = (await screen.findByRole('textbox', { name: '마크다운' })) as HTMLTextAreaElement;
    await userEvent.click(screen.getByRole('button', { name: '복사' }));
    expect(text.selectionStart).toBe(0);
    expect(text.selectionEnd).toBe(MD.length);
    expect(screen.getByRole('status')).toHaveTextContent('길게 눌러 복사해 주세요');
  });

  it('says so when the log cannot load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({}, 500)));
    render(<WorkLogPanel ranges={[{ label: '12월', from: '2026-12-01', to: '2026-12-19' }]} onClose={() => {}} />);
    expect(await screen.findByText('AI 작업 기록을 못 불러왔어요 (500)')).toBeInTheDocument();
  });
});

describe('work log ranges', () => {
  it('offers the month shown up to today, this week and last week (Monday first)', () => {
    // Saturday 19 Dec 2026: this week is Mon 14 to today, last week Mon 7 to Sun 13.
    expect(workLogRanges(new Date(2026, 11, 1), new Date(2026, 11, 19, 15))).toEqual([
      { label: '12월', from: '2026-12-01', to: '2026-12-19' },
      { label: '이번 주', from: '2026-12-14', to: '2026-12-19' },
      { label: '지난 주', from: '2026-12-07', to: '2026-12-13' },
    ]);
    // A Sunday belongs to the week that started the Monday before; a past month runs to its last day.
    expect(workLogRanges(new Date(2026, 10, 1), new Date(2026, 11, 20, 9))).toEqual([
      { label: '11월', from: '2026-11-01', to: '2026-11-30' },
      { label: '이번 주', from: '2026-12-14', to: '2026-12-20' },
      { label: '지난 주', from: '2026-12-07', to: '2026-12-13' },
    ]);
  });

  it('switches the log to the range picked', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (urls.push(url), json(log))));
    render(<WorkLogPanel ranges={workLogRanges(new Date(2026, 11, 1), new Date(2026, 11, 19, 15))} onClose={() => {}} />);
    await screen.findByRole('textbox', { name: '마크다운' });
    expect(screen.getByRole('button', { name: '12월' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: '지난 주' }));
    expect(screen.getByRole('button', { name: '지난 주' })).toHaveAttribute('aria-pressed', 'true');
    await screen.findByText('2026-12-07 ~ 2026-12-13');
    expect(urls).toEqual(['/api/study/worklog?from=2026-12-01&to=2026-12-19', '/api/study/worklog?from=2026-12-07&to=2026-12-13']);
    expect(screen.getByRole('link', { name: '파일로 저장' })).toHaveAttribute('download', 'ai-work-2026-12-07-2026-12-13.md');
  });
});

describe('AI work log on the 기록 tab', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens for the month shown up to today, and a day tap goes back to the day', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      if (url.startsWith('/api/study/worklog')) return json(log);
      const days = Array.from({ length: 31 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, ms: 0, runs: [], ai: { ms: 0, sessions: 0, declared: [] } }));
      return json({ from: '2026-12-01', to: '2026-12-31', days, streak: { current: 0, longest: 0 } });
    }));
    render(<HistoryTab today={new Date(2026, 11, 19, 15)} />);
    await userEvent.click(await screen.findByRole('button', { name: 'AI 작업 기록' }));
    expect(await screen.findByRole('textbox', { name: '마크다운' })).toHaveValue(MD);
    expect(urls).toContain('/api/study/worklog?from=2026-12-01&to=2026-12-19');
    expect(screen.queryByRole('region', { name: '하루 기록' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('gridcell', { name: '3일 0분' }));
    expect(screen.queryByRole('region', { name: 'AI 작업 기록' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: '하루 기록' })).toBeInTheDocument();
  });
});
