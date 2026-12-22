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

  it('shows the snapshot and live updates as a conversation feed', async () => {
    const { unmount } = render(<Live />);
    const source = FakeEventSource.last!;
    expect(source.url).toBe('/api/events/stream');
    expect(screen.getByText('아직 활동이 없어요.')).toBeInTheDocument();

    const time = new Date().toISOString();
    source.emit('snapshot', [ev(2, { time, status: 'waiting_approval' }), ev(1, { time, status: 'ok', result: '24개 통과', durationMs: 2140 })]);
    expect(screen.getByText('실시간')).toBeInTheDocument();
    const feed = screen.getByRole('list', { name: '대화' });
    expect(screen.getByRole('article', { name: '세션 nightly-builder' })).toHaveTextContent('확인 필요');
    expect(screen.getByRole('article', { name: '승인 요청 npm.test' })).not.toHaveClass('focused');
    expect(within(feed).getByLabelText('작업 요약')).toHaveTextContent('2외부 도구');

    // Steps stay folded until asked for.
    expect(within(feed).queryByRole('list', { name: '진행 단계' })).not.toBeInTheDocument();
    await userEvent.click(within(feed).getByRole('button', { name: '단계 2개 모두 보기' }));
    const steps = within(feed).getByRole('list', { name: '진행 단계' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(2);
    expect(steps).toHaveTextContent('24개 통과');
    expect(steps).toHaveTextContent('2.1초');

    source.emit('event', ev(3, { time, tool: 'git.pull' }));
    source.emit('event', ev(2, { time, status: 'error', error: '시간 초과' }));
    expect(within(steps).getAllByRole('listitem').at(-1)).toHaveTextContent('git.pull');
    expect(within(feed).getByRole('list', { name: '문제' })).toHaveTextContent('시간 초과');
    expect(screen.getByRole('article', { name: '세션 nightly-builder' })).toHaveTextContent('작업 중');
    expect(screen.queryByRole('article', { name: /승인 요청/ })).not.toBeInTheDocument();

    unmount();
    expect(source.closed).toBe(true);
  });

  it('puts 세션 and 대화 in their own scrolling columns, each with a heading (R33)', () => {
    render(<Live />);
    const time = new Date().toISOString();
    FakeEventSource.last!.emit('snapshot', [ev(2, { time, status: 'waiting_approval' }), ev(1, { time, status: 'ok' })]);
    const sessions = screen.getByRole('region', { name: '세션' });
    expect(within(sessions).getByRole('heading', { name: /세션/ })).toHaveTextContent('세션1');
    expect(sessions.querySelector('.col-scroll')).toContainElement(screen.getByRole('article', { name: '세션 nightly-builder' }));
    expect(screen.getByRole('heading', { name: /대화/ })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: '대화' })).toHaveClass('col-scroll');
  });

  it('counts the waiting approvals when there is more than one', () => {
    render(<Live />);
    const time = new Date().toISOString();
    FakeEventSource.last!.emit('snapshot', [ev(2, { time, status: 'waiting_approval' })]);
    expect(screen.queryByText(/승인 대기/)).not.toBeInTheDocument();
    FakeEventSource.last!.emit('event', ev(3, { time, status: 'waiting_approval', tool: 'git.push' }));
    expect(screen.getByText('승인 대기 2개')).toBeInTheDocument();
  });

  it('shows a Claude turn as request, summary and answer, never the raw command up front', async () => {
    render(<Live />);
    const claude = { agent: 'claude · my-app', session: 's1', time: new Date().toISOString() };
    FakeEventSource.last!.emit('snapshot', [
      ev(14, { ...claude, kind: 'reply', tool: '답변', input: '테스트 3개가 실패해서 고쳤어요', status: 'ok' }),
      ev(13, { ...claude, tool: 'Edit', input: 'App.tsx 고치기', detail: '/w/src/App.tsx', status: 'ok' }),
      ev(12, { ...claude, tool: 'Bash', input: 'Run tests', detail: 'npm test', status: 'warn', result: '종료 코드 1 · 3 failed' }),
      ev(11, { ...claude, kind: 'prompt', tool: '요청', input: '테스트 돌려줘', status: 'ok' }),
    ]);
    const session = screen.getByRole('article', { name: '세션 claude · my-app' });
    expect(session).toHaveTextContent('my-app');
    expect(session).toHaveTextContent('완료');
    expect(session).toHaveTextContent('테스트 돌려줘');
    const feed = screen.getByRole('list', { name: '대화' });
    expect(feed).toHaveTextContent('요청테스트 돌려줘');
    const summary = within(feed).getByLabelText('작업 요약');
    expect(summary).toHaveTextContent('1수정');
    expect(summary).toHaveTextContent('1명령');
    expect(summary).toHaveTextContent('고친 파일App.tsx');
    expect(feed).toHaveTextContent('답변테스트 3개가 실패해서 고쳤어요');
    expect(feed).not.toHaveTextContent('npm test');
    await userEvent.click(within(feed).getByRole('button', { name: /모두 보기/ }));
    expect(feed).toHaveTextContent('Run tests');
    expect(feed).toHaveTextContent('npm test');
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
    expect(screen.getByRole('article', { name: /승인 요청/ })).toHaveTextContent('builder: main에 push');
    await userEvent.click(screen.getByRole('button', { name: '허용' }));
    expect(fetchMock).toHaveBeenCalledWith('/api/approvals/4', expect.objectContaining({ method: 'POST', body: JSON.stringify({ decision: 'allow' }) }));
    // Buttons stay disabled until the server's update removes the card.
    expect(screen.getByRole('button', { name: '거부' })).toBeDisabled();
    FakeEventSource.last!.emit('event', ev(4, { status: 'ok', result: '허용됨' }));
    expect(screen.queryByRole('article', { name: /승인 요청/ })).not.toBeInTheDocument();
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
