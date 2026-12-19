import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { apiFetch, FakeEventSource } from './test-utils';

describe('pairing', () => {
  beforeEach(() => vi.stubGlobal('EventSource', FakeEventSource));
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the code when the server wants it, then opens the panel', async () => {
    let paired = false;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/health') return new Response(JSON.stringify({ ok: true, pairing: paired ? 'paired' : 'needed' }));
      if (url === '/api/pair') {
        const { code } = JSON.parse(String(init?.body));
        if (code !== '123456') return new Response('{}', { status: 403 });
        paired = true;
        return new Response('{"ok":true}');
      }
      return apiFetch(url);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    const input = await screen.findByLabelText('페어링 코드');
    await userEvent.type(input, 'wrong');
    await userEvent.click(screen.getByRole('button', { name: '연결' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('코드가 맞지 않아요');

    await userEvent.clear(input);
    await userEvent.type(input, '123456');
    await userEvent.click(screen.getByRole('button', { name: '연결' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('서버 연결됨'));
    expect(screen.getByRole('tablist')).toBeInTheDocument();
  });
});
