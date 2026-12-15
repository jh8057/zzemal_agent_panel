import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityTab } from './ActivityTab';
import { FakeEventSource, ev } from './test-utils';
import { mergeEvent, useActivity } from './useActivity';

function Live() {
  const a = useActivity();
  return <ActivityTab events={a.events} state={a.state} focusId={a.newApproval} />;
}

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
    const { unmount } = render(<Live />);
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
    expect(screen.getByRole('article', { name: '승인 요청 npm.test' })).not.toHaveClass('focused');

    source.emit('event', ev(3, { tool: 'git.pull' }));
    source.emit('event', ev(2, { status: 'error', error: '시간 초과' }));
    expect(within(timeline).getAllByRole('listitem')[0]).toHaveTextContent('git.pull');
    expect(timeline).toHaveTextContent('시간 초과');
    expect(screen.getByLabelText('실행 중')).toHaveTextContent('1');
    expect(screen.getByLabelText('승인 대기')).toHaveTextContent('0');
    expect(screen.getByLabelText('실패')).toHaveTextContent('1');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();

    unmount();
    expect(source.closed).toBe(true);
  });

  it('highlights an approval request that arrives live', () => {
    render(<Live />);
    const source = FakeEventSource.last!;
    source.emit('snapshot', []);
    source.emit('event', ev(5, { tool: 'lamp.set_color', status: 'waiting_approval' }));
    expect(screen.getByRole('article', { name: '승인 요청 lamp.set_color' })).toHaveClass('focused');
  });

  it('sends allow / reject from the approval card', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<Live />);
    FakeEventSource.last!.emit('snapshot', [ev(4, { status: 'waiting_approval', tool: 'request_approval', agent: 'builder', input: 'main에 push' })]);
    expect(screen.getByRole('article')).toHaveTextContent('builder: main에 push');
    await userEvent.click(screen.getByRole('button', { name: '허용' }));
    expect(fetchMock).toHaveBeenCalledWith('/api/approvals/4', expect.objectContaining({ method: 'POST', body: JSON.stringify({ decision: 'allow' }) }));
    // Buttons stay disabled until the server's update removes the card.
    expect(screen.getByRole('button', { name: '거부' })).toBeDisabled();
    FakeEventSource.last!.emit('event', ev(4, { status: 'ok', result: '허용됨' }));
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });

  it('says so when the request was already handled', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    render(<Live />);
    FakeEventSource.last!.emit('snapshot', [ev(4, { status: 'waiting_approval' })]);
    await userEvent.click(screen.getByRole('button', { name: '거부' }));
    expect(await screen.findByText('이미 처리된 요청이에요')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '거부' })).toBeEnabled();
  });

  it('shows when the stream drops', () => {
    render(<Live />);
    act(() => FakeEventSource.last!.onerror?.());
    expect(screen.getByText('다시 연결 중')).toBeInTheDocument();
  });
});
