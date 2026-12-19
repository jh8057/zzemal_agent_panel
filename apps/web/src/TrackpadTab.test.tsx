import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TrackpadTab } from './TrackpadTab';

/** WebSocket stand-in that records what the tab sends. */
class FakeSocket {
  static OPEN = 1;
  static last: FakeSocket | null = null;
  readyState = 0;
  sent: unknown[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.last = this;
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
  }
  open() {
    act(() => {
      this.readyState = 1;
      this.onopen?.();
    });
  }
  receive(msg: object) {
    act(() => this.onmessage?.({ data: JSON.stringify(msg) }));
  }
}

describe('TrackpadTab', () => {
  beforeEach(() => vi.stubGlobal('WebSocket', FakeSocket));
  afterEach(() => vi.unstubAllGlobals());

  it('opens the socket only while shown and draws the pointer', () => {
    const { unmount } = render(<TrackpadTab />);
    const ws = FakeSocket.last!;
    expect(ws.url).toMatch(/^ws:\/\/.+\/api\/trackpad$/);
    expect(screen.getByRole('status', { name: '트랙패드 연결' })).toHaveTextContent('연결 중');
    ws.open();
    expect(screen.getByRole('status', { name: '트랙패드 연결' })).toHaveTextContent('연결됨');
    ws.receive({ t: 'pointer', x: 720, y: 450, width: 1440, height: 900, real: false, note: '데모 모드' });
    expect(screen.getByLabelText('포인터 720, 450')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('미리보기 모드. 데모 모드');
    ws.receive({ t: 'pointer', x: 720, y: 450, width: 1440, height: 900, real: true, note: 'Mac의 손쉬운 사용 권한이 필요해요' });
    expect(screen.getByRole('note')).toHaveTextContent('Mac을 직접 움직여요. Mac의 손쉬운 사용 권한이 필요해요');
    unmount();
    expect(ws.closed).toBe(true);
  });

  it('sends moves and taps from the pad', () => {
    render(<TrackpadTab />);
    const ws = FakeSocket.last!;
    ws.open();
    const pad = screen.getByLabelText('트랙패드');
    fireEvent.pointerDown(pad, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(pad, { pointerId: 1, clientX: 110, clientY: 100 });
    fireEvent.pointerUp(pad, { pointerId: 1 });
    expect(ws.sent[0]).toEqual({ t: 'move', dx: 16, dy: 0 });
  });

  it('sends text, keys and shortcuts', async () => {
    render(<TrackpadTab />);
    const ws = FakeSocket.last!;
    ws.open();
    await userEvent.type(screen.getByLabelText('보낼 글자'), '안녕');
    await userEvent.click(screen.getByRole('button', { name: '보내기' }));
    await userEvent.click(screen.getByRole('button', { name: '키 enter' }));
    await userEvent.click(screen.getByRole('button', { name: '복사' }));
    expect(ws.sent).toEqual([
      { t: 'text', text: '안녕' },
      { t: 'key', key: 'enter' },
      { t: 'shortcut', combo: 'cmd+c' },
    ]);
    expect(screen.getByLabelText('보낼 글자')).toHaveValue('');
  });

  it('sends nothing while disconnected and reconnects after a drop', () => {
    vi.useFakeTimers();
    render(<TrackpadTab />);
    const first = FakeSocket.last!;
    fireEvent.click(screen.getByRole('button', { name: '키 enter' }));
    expect(first.sent).toEqual([]);
    act(() => first.onclose?.());
    expect(screen.getByRole('status', { name: '트랙패드 연결' })).toHaveTextContent('끊김');
    act(() => vi.advanceTimersByTime(2000));
    expect(FakeSocket.last).not.toBe(first);
    vi.useRealTimers();
  });
});
