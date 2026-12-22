import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StudySummary } from './api';
import { StudyCard, StudyStrip } from './StudyCard';
import { useStudy } from './useStudy';
import { study } from './test-utils';

const MIN = 60_000;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const base = { ...study, state: 'idle', tag: '개발', tags: ['개발', '글쓰기'], todayTags: [] } as StudySummary;

function Harness() {
  const s = useStudy();
  return (
    <>
      <StudyCard study={s} />
      <StudyStrip study={s} />
    </>
  );
}

describe('activity tags on the timer', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the last tag picked, switches with one tap, and clears with a second tap', async () => {
    const puts: unknown[] = [];
    let state = base;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        expect(url).toBe('/api/study/tag');
        const { tag } = JSON.parse(String(init.body)) as { tag: string | null };
        puts.push(tag);
        state = { ...state, tag };
      }
      return json(state);
    }));
    render(<Harness />);
    const tags = within(await screen.findByRole('group', { name: '활동 태그' }));
    expect(tags.getByRole('button', { name: '개발' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(tags.getByRole('button', { name: '글쓰기' }));
    expect(await tags.findByRole('button', { name: '글쓰기', pressed: true })).toBeInTheDocument();
    await userEvent.click(tags.getByRole('button', { name: '글쓰기' }));
    expect(await tags.findByRole('button', { name: '글쓰기', pressed: false })).toBeInTheDocument();
    // The dashboard has the same choice as a menu.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '활동 태그' }), '개발');
    expect(await tags.findByRole('button', { name: '개발', pressed: true })).toBeInTheDocument();
    expect(puts).toEqual(['글쓰기', null, '개발']);
  });

  it('adds and removes tags, and shows why one was refused', async () => {
    let state = base;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST' || init?.method === 'DELETE') {
        const { name } = JSON.parse(String(init.body)) as { name: string };
        if (init.method === 'POST' && state.tags!.includes(name)) return json({ error: 'exists', message: '이미 있는 태그예요' }, 400);
        state = { ...state, tags: init.method === 'POST' ? [...state.tags!, name] : state.tags!.filter((t) => t !== name) };
      }
      return json(state);
    }));
    render(<StudyCardOnly />);
    await userEvent.click(await screen.findByRole('button', { name: '태그 편집' }));
    const field = screen.getByRole('textbox', { name: '새 태그' });
    await userEvent.type(field, '개발{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('이미 있는 태그예요');
    expect(field).toHaveValue('개발');
    await userEvent.clear(field);
    await userEvent.type(field, '독서{Enter}');
    expect(await screen.findByRole('button', { name: '독서 지우기' })).toBeInTheDocument();
    expect(field).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: '글쓰기 지우기' }));
    await userEvent.click(screen.getByRole('button', { name: '완료' }));
    expect(screen.queryByRole('button', { name: '글쓰기' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '독서' })).toBeInTheDocument();
  });

  it('counts running time toward the picked tag between refreshes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const tags = [{ tag: '글쓰기', ms: 20 * MIN }, { tag: '개발', ms: 5 * MIN - 2000 }];
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...base, state: 'running', todayTags: tags })));
    render(<StudyCardOnly />);
    expect(await screen.findByText('글쓰기 20분 · 개발 4분')).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText('글쓰기 20분 · 개발 5분')).toBeInTheDocument();
  });

  it('shows no tag controls when the server has no tags yet', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(study)));
    render(<Harness />);
    await screen.findByRole('region', { name: '순공 타이머' });
    expect(screen.queryByRole('group', { name: '활동 태그' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: '활동 태그' })).not.toBeInTheDocument();
  });
});

function StudyCardOnly() {
  return <StudyCard study={useStudy()} />;
}
