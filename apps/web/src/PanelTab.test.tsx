import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelTab } from './PanelTab';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const buttons = [
  { id: 'briefing', label: '오늘 브리핑', tool: 'fake/briefing', icon: '☀️' },
  { id: 'stop-all', label: '모두 멈춤', tool: 'fake/stop_all' },
  { id: 'danger', label: '위험', tool: 'fake/danger', risky: true },
];

describe('PanelTab', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the button grid and a result card after a press', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/panel') return json({ buttons });
      expect(url).toBe('/api/actions/briefing');
      expect(init?.method).toBe('POST');
      return json({ buttonId: 'briefing', tool: 'fake/briefing', durationMs: 1, card: { title: '오늘 브리핑', status: 'ok', lines: ['일정 3개'] } });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<PanelTab />);
    const btn = await screen.findByRole('button', { name: /오늘 브리핑/ });
    expect(screen.getByRole('button', { name: '모두 멈춤' })).toBeInTheDocument();
    await userEvent.click(btn);
    const card = await screen.findByRole('region', { name: '실행 결과' });
    expect(card).toHaveTextContent('일정 3개');
    expect(card).toHaveClass('result-ok');
  });

  it('shows an error card when the server refuses a tool', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url === '/api/panel'
        ? json({ buttons })
        : json({ buttonId: 'stop-all', tool: 'x', durationMs: 0, card: { title: '모두 멈춤', status: 'error', lines: ['허용되지 않은 툴이에요'] } }, 403),
    ));
    render(<PanelTab />);
    await userEvent.click(await screen.findByRole('button', { name: '모두 멈춤' }));
    const card = await screen.findByRole('region', { name: '실행 결과' });
    expect(card).toHaveClass('result-error');
    expect(card).toHaveTextContent('허용되지 않은 툴이에요');
  });

  it('shows an error card when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/panel') return json({ buttons });
      throw new Error('network down');
    }));
    render(<PanelTab />);
    await userEvent.click(await screen.findByRole('button', { name: '모두 멈춤' }));
    expect(await screen.findByRole('region', { name: '실행 결과' })).toHaveTextContent('network down');
  });

  it('asks before running a risky button, and runs it only after 실행', async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/panel') return json({ buttons });
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return json({ buttonId: 'danger', tool: 'fake/danger', durationMs: 0, card: { title: '위험', status: 'ok', lines: ['했어요'] } });
    }));
    render(<PanelTab />);
    await userEvent.click(await screen.findByRole('button', { name: '위험' }));
    expect(screen.getByRole('region', { name: '실행 확인' })).toHaveTextContent('위험: 정말 실행할까요?');
    expect(screen.getByRole('button', { name: /오늘 브리핑/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('region', { name: '실행 확인' })).not.toBeInTheDocument();
    expect(calls).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: '위험' }));
    await userEvent.click(screen.getByRole('button', { name: '실행' }));
    expect(await screen.findByRole('region', { name: '실행 결과' })).toHaveTextContent('했어요');
    expect(calls).toEqual([{ url: '/api/actions/danger', body: { confirm: true } }]);
  });

  it('shows the confirm step when the server asks for it', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/panel') return json({ buttons });
      const confirmed = JSON.parse(String(init?.body)).confirm === true;
      return confirmed
        ? json({ buttonId: 'stop-all', tool: 'fake/stop_all', durationMs: 0, card: { title: '모두 멈춤', status: 'ok', lines: ['멈췄어요'] } })
        : json({ needsConfirm: true, buttonId: 'stop-all', message: '모두 멈춤: 정말 실행할까요?' }, 409);
    }));
    render(<PanelTab />);
    await userEvent.click(await screen.findByRole('button', { name: '모두 멈춤' }));
    expect(await screen.findByRole('region', { name: '실행 확인' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '실행' }));
    expect(await screen.findByRole('region', { name: '실행 결과' })).toHaveTextContent('멈췄어요');
  });

  it('says so when the config has the wrong shape', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ ok: true })));
    render(<PanelTab />);
    expect(await screen.findByText('패널 설정 형식이 잘못됐어요')).toBeInTheDocument();
  });

  it('says so when the config cannot load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'x' }, 500)));
    render(<PanelTab />);
    await waitFor(() => expect(screen.getByText(/패널 설정을 못 불러왔어요/)).toBeInTheDocument());
  });
});
