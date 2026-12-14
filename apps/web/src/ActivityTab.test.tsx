import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityEvent } from './api';
import { ActivityTab } from './ActivityTab';
import { mergeEvent } from './useActivity';

/** Minimal EventSource stand-in: jsdom has none. */
class FakeEventSource {
  static last: FakeEventSource | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private handlers = new Map<string, (m: MessageEvent) => void>();
  constructor(public url: string) {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, fn: (m: MessageEvent) => void) {
    this.handlers.set(type, fn);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: unknown) {
    act(() => this.handlers.get(type)?.(new MessageEvent(type, { data: JSON.stringify(data) })));
  }
}

const ev = (id: number, over: Partial<ActivityEvent> = {}): ActivityEvent => ({
  id,
  time: '2026-12-15T00:00:00Z',
  agent: 'nightly-builder',
  tool: 'npm.test',
  input: 'apps/server',
  status: 'running',
  ...over,
});

describe('mergeEvent', () => {
  it('replaces a known id and puts new ids first', () => {
    const list = [ev(2), ev(1)];
    expect(mergeEvent(list, ev(1, { status: 'ok' })).map((e) => [e.id, e.status])).toEqual([[2, 'running'], [1, 'ok']]);
    expect(mergeEvent(list, ev(3)).map((e) => e.id)).toEqual([3, 2, 1]);
  });
});

describe('ActivityTab', () => {
  beforeEach(() => vi.stubGlobal('EventSource', FakeEventSource));
  afterEach(() => vi.unstubAllGlobals());

  it('shows the snapshot, live updates and status counts', () => {
    const { unmount } = render(<ActivityTab />);
    const source = FakeEventSource.last!;
    expect(source.url).toBe('/api/events/stream');
    expect(screen.getByText('아직 활동이 없어요.')).toBeInTheDocument();

    source.emit('snapshot', [ev(2, { status: 'waiting_approval' }), ev(1, { status: 'ok', result: '24개 통과', durationMs: 2140 })]);
    expect(screen.getByText('실시간')).toBeInTheDocument();
    const timeline = screen.getByRole('list', { name: '활동 타임라인' });
    expect(within(timeline).getAllByRole('listitem')).toHaveLength(2);
    expect(timeline).toHaveTextContent('24개 통과');
    expect(timeline).toHaveTextContent('2.1초');
    expect(screen.getByLabelText('승인 대기')).toHaveTextContent('1');

    source.emit('event', ev(3, { tool: 'git.pull' }));
    source.emit('event', ev(2, { status: 'error', error: '시간 초과' }));
    expect(within(timeline).getAllByRole('listitem')[0]).toHaveTextContent('git.pull');
    expect(timeline).toHaveTextContent('시간 초과');
    expect(screen.getByLabelText('실행 중')).toHaveTextContent('1');
    expect(screen.getByLabelText('승인 대기')).toHaveTextContent('0');
    expect(screen.getByLabelText('실패')).toHaveTextContent('1');

    unmount();
    expect(source.closed).toBe(true);
  });

  it('shows when the stream drops', () => {
    render(<ActivityTab />);
    act(() => FakeEventSource.last!.onerror?.());
    expect(screen.getByText('다시 연결 중')).toBeInTheDocument();
  });
});
