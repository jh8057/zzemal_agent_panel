import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MediaCard } from './MediaCard';
import { PanelTab } from './PanelTab';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const state = (volume: number, over = {}) => ({ volume, muted: false, real: false, note: 'Mac의 음량은 바뀌지 않아요 (데모 모드)', ...over });

/** A server that keeps one volume, and records each request. */
function server(start = 40) {
  let volume = start;
  const calls: string[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${url}${init?.body ? ` ${String(init.body)}` : ''}`);
    if (url === '/api/panel') return json({ buttons: [] });
    if (url === '/api/media/volume') {
      volume = (JSON.parse(String(init?.body)) as { level: number }).level;
      return json(state(volume));
    }
    if (url.startsWith('/api/media')) return json(state(volume));
    return json({}, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls };
}

describe('MediaCard', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the volume, and says when nothing reaches the Mac', async () => {
    server(40);
    render(<MediaCard />);
    expect(await screen.findByText('40')).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: '음량' })).toHaveValue('40');
    expect(screen.getByText(/데모 모드/)).toBeInTheDocument();
  });

  it('presses play, previous and next', async () => {
    const s = server();
    render(<MediaCard />);
    await screen.findByText('40');
    await userEvent.click(screen.getByRole('button', { name: '재생·일시정지' }));
    await userEvent.click(screen.getByRole('button', { name: '다음 곡' }));
    await userEvent.click(screen.getByRole('button', { name: '이전 곡' }));
    expect(s.calls.filter((c) => c.startsWith('POST'))).toEqual(['POST /api/media/play', 'POST /api/media/next', 'POST /api/media/previous']);
  });

  it('sends a slider drag once it rests, as one request', async () => {
    const s = server();
    render(<MediaCard delayMs={200} />);
    await screen.findByText('40');
    vi.useFakeTimers();
    const slider = screen.getByRole('slider', { name: '음량' });
    for (const v of [45, 52, 60, 70]) fireEvent.change(slider, { target: { value: String(v) } });
    expect(screen.getByText('70')).toBeInTheDocument();
    expect(s.calls.filter((c) => c.startsWith('PUT'))).toEqual([]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(s.calls.filter((c) => c.startsWith('PUT'))).toEqual(['PUT /api/media/volume {"level":70}']);
  });

  it('shows the reason when the Mac refuses', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url === '/api/media' ? json(state(30, { real: true, note: undefined })) : json({ error: 'media_failed', message: 'osascript가 응답하지 않아요' }, 502),
    ));
    render(<MediaCard />);
    await screen.findByText('30');
    await userEvent.click(screen.getByRole('button', { name: '다음 곡' }));
    expect(await screen.findByText('osascript가 응답하지 않아요')).toBeInTheDocument();
  });

  it('sits on the Panel tab only when asked for', async () => {
    const s = server();
    const { unmount } = render(<PanelTab media />);
    expect(await screen.findByRole('region', { name: '음악·음량' })).toBeInTheDocument();
    unmount();
    s.calls.length = 0;
    render(<PanelTab />);
    await waitFor(() => expect(s.calls).toEqual(['GET /api/panel']));
    expect(screen.queryByRole('region', { name: '음악·음량' })).toBeNull();
  });
});
