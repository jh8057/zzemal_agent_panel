import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

describe('App', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      new Response(JSON.stringify(url === '/api/panel' ? { buttons: [] } : { ok: true }), { status: 200 }),
    ));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('starts on the dashboard tab and switches tabs', async () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: '대시보드' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: '패널' }));
    expect(screen.getByRole('heading', { name: '패널' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '패널' })).toHaveAttribute('aria-selected', 'true');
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
});
