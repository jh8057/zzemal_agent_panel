import { useEffect, useRef } from 'react';
import type { ActivityEvent, EventStatus } from './api';
import type { StreamState } from './useActivity';

const STATUS_LABEL: Record<EventStatus, string> = {
  running: '실행 중',
  waiting_approval: '승인 대기',
  ok: '완료',
  error: '실패',
};

const STREAM_LABEL: Record<StreamState, string> = {
  connecting: '연결 중',
  live: '실시간',
  reconnecting: '다시 연결 중',
};

const CARDS: EventStatus[] = ['running', 'waiting_approval', 'error'];

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

const duration = (ms?: number) => (ms === undefined ? '' : ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}초`);

type Props = {
  events: ActivityEvent[];
  state: StreamState;
  /** Approval card to scroll to and highlight. */
  focusId?: number | null;
};

export function ActivityTab({ events, state, focusId = null }: Props) {
  const count = (s: EventStatus) => events.filter((e) => e.status === s).length;
  const approvals = events.filter((e) => e.status === 'waiting_approval');
  const focused = useRef<HTMLElement>(null);

  useEffect(() => {
    focused.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, [focusId]);

  return (
    <div className="activity">
      <p className={`stream stream-${state}`}>{STREAM_LABEL[state]}</p>
      {approvals.length > 0 && (
        <div className="approvals">
          {approvals.map((e) => (
            <article
              key={e.id}
              ref={e.id === focusId ? focused : undefined}
              className={e.id === focusId ? 'approval-card focused' : 'approval-card'}
              aria-label={`승인 요청 ${e.tool}`}
            >
              <h2>승인 요청</h2>
              <p>
                <strong>{e.agent}</strong> 이(가) <code>{e.tool}</code> 를 실행하려고 해요.
              </p>
              <p className="approval-input">{e.input}</p>
              <p className="hint">허용 / 거부 버튼은 6번 항목에서 붙어요.</p>
            </article>
          ))}
        </div>
      )}
      <div className="status-cards">
        {CARDS.map((s) => (
          <div key={s} className={`status-card status-${s}`} aria-label={STATUS_LABEL[s]}>
            <span className="status-count">{count(s)}</span>
            <span>{STATUS_LABEL[s]}</span>
          </div>
        ))}
      </div>
      {events.length === 0 ? (
        <p className="placeholder">아직 활동이 없어요.</p>
      ) : (
        <ol className="timeline" aria-label="활동 타임라인">
          {events.map((e) => (
            <Row key={e.id} e={e} />
          ))}
        </ol>
      )}
    </div>
  );
}

function Row({ e }: { e: ActivityEvent }) {
  return (
    <li className={`event status-${e.status}`}>
      <time dateTime={e.time}>{time(e.time)}</time>
      <span className="event-agent">{e.agent}</span>
      <span className="event-tool">{e.tool}</span>
      <span className="event-input">{e.input}</span>
      <span className="event-outcome">{e.status === 'error' ? e.error : e.result ?? STATUS_LABEL[e.status]}</span>
      <span className="event-duration">{duration(e.durationMs)}</span>
    </li>
  );
}
