import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PromptsTab } from './PromptsTab';
import type { Prompt } from './api';

const prompt = (id: number, over: Partial<Prompt> = {}): Prompt => ({
  id,
  title: `프롬프트 ${id}`,
  body: `내용 ${id}`,
  uses: 0,
  lastUsed: null,
  created: '2026-12-20T00:00:00Z',
  updated: '2026-12-20T00:00:00Z',
  ...over,
});

type Call = { url: string; method: string; body?: unknown };

function serve(prompts: Prompt[], paste: (id: number, submit: boolean) => object = (id) => ({ prompt: { ...prompts.find((p) => p.id === id)!, uses: 1 }, real: true })) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });
      const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
      if (url === '/api/prompts' && method === 'GET') return ok({ prompts });
      if (url === '/api/prompts' && method === 'POST') {
        if (!body.title) return ok({ error: 'bad_prompt', message: '제목을 적어 주세요' }, 400);
        return ok({ prompt: prompt(99, body) }, 201);
      }
      const m = /^\/api\/prompts\/(\d+)(\/paste)?$/.exec(url);
      if (m && m[2]) return ok(paste(Number(m[1]), body.submit));
      if (m && method === 'PUT') return ok({ prompt: prompt(Number(m[1]), body) });
      if (m && method === 'DELETE') return ok({ ok: true });
      return ok({ error: 'not_found' }, 404);
    }),
  );
  return calls;
}

describe('PromptsTab', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('pastes a prompt, or pastes and sends it, and shows the use count', async () => {
    const calls = serve([prompt(1, { title: '계획 먼저' })]);
    render(<PromptsTab />);
    const card = await screen.findByRole('article', { name: '프롬프트 계획 먼저' });
    expect(within(card).getByText('아직 안 씀')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: '보내기' }));
    expect(await screen.findByRole('status')).toHaveTextContent('계획 먼저: Mac에 붙여넣고 보냈어요');
    expect(within(card).getByText('1회 사용')).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/api/prompts/1/paste')?.body).toEqual({ submit: true });
  });

  it('says why when nothing reached the Mac', async () => {
    serve([prompt(1)], (id) => ({ prompt: prompt(id), real: false, note: 'Mac에는 붙여넣지 않았어요 (데모 모드)' }));
    render(<PromptsTab />);
    await userEvent.click(await screen.findByRole('button', { name: '붙여넣기' }));
    expect(await screen.findByRole('status')).toHaveTextContent('데모 모드');
  });

  it('adds a prompt, showing the server reason when it is refused', async () => {
    const calls = serve([]);
    render(<PromptsTab />);
    await userEvent.click(await screen.findByRole('button', { name: /새 프롬프트/ }));
    await userEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('제목을 적어 주세요');
    await userEvent.type(screen.getByLabelText('제목'), '리뷰');
    await userEvent.type(screen.getByLabelText('프롬프트'), '변경을 검토해줘');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByRole('article', { name: '프롬프트 리뷰' })).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({ title: '리뷰', body: '변경을 검토해줘' });
  });

  it('edits and deletes a prompt, asking once before deleting', async () => {
    const calls = serve([prompt(1, { title: '옛 제목' }), prompt(2)]);
    render(<PromptsTab />);
    await userEvent.click(await screen.findByRole('button', { name: '옛 제목 편집' }));
    const title = screen.getByLabelText('제목');
    await userEvent.clear(title);
    await userEvent.type(title, '새 제목');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByRole('article', { name: '프롬프트 새 제목' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '프롬프트 2 편집' }));
    await userEvent.click(screen.getByRole('button', { name: '지우기' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: '정말 지우기' }));
    await waitFor(() => expect(screen.queryByRole('article', { name: '프롬프트 프롬프트 2' })).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === 'DELETE')?.url).toBe('/api/prompts/2');
  });
});
