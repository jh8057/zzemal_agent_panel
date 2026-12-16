import { useEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from 'react';
import { decideApproval, type ActivityEvent, type EventStatus } from './api';
import { buildTurns, splitAgent, summarizeSessions, turnState, type SessionSummary, type Turn, type TurnState } from './conversation';
import type { StreamState } from './useActivity';
import { useNow } from './useNow';

const STEP_LABEL: Record<EventStatus, string> = {
  running: '실행 중',
  waiting_approval: '승인 대기',
  ok: '완료',
  warn: '경고',
  error: '실패',
};

export const STATE_LABEL: Record<TurnState, string> = {
  working: '작업 중',
  waiting: '확인 필요',
  done: '완료',
  failed: '실패',
  idle: '대기',
};

const STREAM_LABEL: Record<StreamState, string> = {
  connecting: '연결 중',
  live: '실시간',
  reconnecting: '다시 연결 중',
};

/** Steps shown per turn before "earlier steps". */
const VISIBLE_STEPS = 5;
/** Turns shown in the feed. */
const MAX_TURNS = 30;
/** Longer messages are clamped until tapped. */
const LONG_TEXT = 220;

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });

const duration = (ms?: number) => (ms === undefined ? '' : ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}초`);

export function ago(iso: string, now: number) {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return '방금';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}분 전`;
  if (s < 86_400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86_400)}일 전`;
}

/** Short tag for a tool: `server·tool` for `mcp__server__tool`, else the tool's own name. */
export function toolTag(tool: string) {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool);
  return mcp ? `${mcp[1]}·${mcp[2]}` : tool;
}

type Props = {
  events: ActivityEvent[];
  state: StreamState;
  /** Approval card to scroll to and highlight. */
  focusId?: number | null;
};

export function ActivityTab({ events, state, focusId = null }: Props) {
  const now = useNow(15_000).getTime();
  const approvals = events.filter((e) => e.status === 'waiting_approval');
  const turns = useMemo(() => buildTurns(events), [events]);
  const sessions = useMemo(() => summarizeSessions(turns, now), [turns, now]);
  const focused = useRef<HTMLElement>(null);

  useEffect(() => {
    focused.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, [focusId]);

  return (
    <div className="activity">
      <p className={`stream stream-${state}`}>
        <span className="pulse" aria-hidden="true" />
        {STREAM_LABEL[state]}
      </p>

      {approvals.length > 0 && (
        <div className="approvals">
          {approvals.map((e) => (
            <ApprovalCard key={e.id} e={e} focused={e.id === focusId} cardRef={e.id === focusId ? focused : undefined} />
          ))}
        </div>
      )}

      {events.length === 0 ? (
        <div className="empty">
          <span className="empty-mark" aria-hidden="true">◌</span>
          <p className="placeholder">아직 활동이 없어요.</p>
          <p className="empty-hint">Claude Code에 일을 시키면 요청, 진행 단계, 답변이 여기에 쌓여요.</p>
        </div>
      ) : (
        <>
          <section className="sessions" aria-label="세션">
            {sessions.map((s, i) => (
              <SessionCard key={s.group} s={s} now={now} index={i} />
            ))}
          </section>

          <h2 className="section-title">
            <span>대화</span>
            <span className="section-count">{Math.min(turns.length, MAX_TURNS)}</span>
          </h2>
          <ol className="feed" aria-label="대화">
            {turns.slice(0, MAX_TURNS).map((t) => (
              <TurnCard key={t.key} t={t} now={now} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

function SessionCard({ s, now, index }: { s: SessionSummary; now: number; index: number }) {
  const { who, project } = splitAgent(s.agent);
  const doing = s.state === 'done' ? s.turn.reply?.input : (s.current?.input ?? s.turn.prompt?.input);
  return (
    <article className={`session state-${s.state}`} aria-label={`세션 ${s.agent}`} style={{ '--i': index } as CSSProperties}>
      <header className="session-head">
        <span className="session-project">{project ?? who}</span>
        <span className={`state-pill state-${s.state}`}>{STATE_LABEL[s.state]}</span>
      </header>
      {s.turn.prompt && <p className="session-ask">“{s.turn.prompt.input}”</p>}
      {doing && <p className="session-now">{doing}</p>}
      <footer className="session-foot">
        <span>{project ? who : '에이전트'}</span>
        <span>{s.stepCount}단계</span>
        <span>{ago(s.turn.lastTime, now)}</span>
      </footer>
    </article>
  );
}

function TurnCard({ t, now }: { t: Turn; now: number }) {
  const [all, setAll] = useState(false);
  const state = turnState(t, now);
  const { who, project } = splitAgent(t.agent);
  const hidden = all ? 0 : Math.max(0, t.steps.length - VISIBLE_STEPS);
  const steps = t.steps.slice(hidden);
  const started = t.prompt?.time ?? t.steps[0]?.time ?? t.reply?.time ?? t.lastTime;

  return (
    <li className={`turn state-${state}`}>
      <header className="turn-head">
        <span className="turn-agent">
          <span className="turn-project">{project ?? who}</span>
          {project && <span className="turn-who">{who}</span>}
        </span>
        <span className="turn-meta">
          <time dateTime={started}>{clock(started)}</time>
          <span className={`state-pill state-${state}`}>{STATE_LABEL[state]}</span>
        </span>
      </header>

      {t.prompt && <Message className="msg msg-prompt" label="요청" text={t.prompt.input} />}

      {t.steps.length > 0 && (
        <div className="steps">
          {hidden > 0 && (
            <button className="steps-more" onClick={() => setAll(true)}>
              이전 단계 {hidden}개 더 보기
            </button>
          )}
          <ol className="step-list" aria-label="진행 단계">
            {steps.map((s) => (
              <Step key={s.id} e={s} />
            ))}
          </ol>
        </div>
      )}

      {t.reply && <Message className="msg msg-reply" label="답변" text={t.reply.input} />}
    </li>
  );
}

function Message({ className, label, text }: { className: string; label: string; text: string }) {
  const long = text.length > LONG_TEXT;
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <span className="msg-label">{label}</span>
      <p className={long && !open ? 'msg-text clamped' : 'msg-text'}>{text}</p>
      {long && (
        <button className="msg-toggle" onClick={() => setOpen((o) => !o)}>
          {open ? '접기' : '전체 보기'}
        </button>
      )}
    </div>
  );
}

function Step({ e }: { e: ActivityEvent }) {
  const [open, setOpen] = useState(false);
  const notice = e.kind === 'notice';
  const outcome =
    e.status === 'error' ? e.error : e.status === 'running' || e.status === 'waiting_approval' ? STEP_LABEL[e.status] : e.result;
  const expandable = !!e.detail || (outcome?.length ?? 0) > 60;
  const body = (
    <>
      <span className="step-dot" aria-hidden="true" />
      <span className="step-main">
        <span className="step-text">{e.input || toolTag(e.tool)}</span>
        {outcome && !notice && <span className="step-outcome">{outcome}</span>}
      </span>
      <span className="step-side">
        <span className="step-tool">{notice ? '알림' : toolTag(e.tool)}</span>
        <span className="step-time">{duration(e.durationMs)}</span>
      </span>
    </>
  );
  return (
    <li className={`step status-${e.status}${notice ? ' step-notice' : ''}`}>
      {expandable ? (
        <button className="step-row" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {body}
        </button>
      ) : (
        <div className="step-row">{body}</div>
      )}
      {open && (
        <div className="step-detail">
          {e.detail && <pre>{e.detail}</pre>}
          {outcome && <p>{outcome}</p>}
        </div>
      )}
    </li>
  );
}

function ApprovalCard({ e, focused, cardRef }: { e: ActivityEvent; focused: boolean; cardRef?: Ref<HTMLElement> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decide = async (decision: 'allow' | 'reject') => {
    setBusy(true);
    setError(null);
    try {
      // The card disappears when the server's update arrives over the stream.
      await decideApproval(e.id, decision);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  return (
    <article ref={cardRef} className={focused ? 'approval-card focused' : 'approval-card'} aria-label={`승인 요청 ${e.tool}`}>
      <span className="approval-eyebrow">승인 요청</span>
      {e.tool === 'request_approval' ? (
        // Asked through the panel MCP server: the input is the request itself.
        <p className="approval-text">
          <strong>{e.agent}</strong>: {e.input}
        </p>
      ) : (
        <>
          <p className="approval-text">
            <strong>{e.agent}</strong> 이(가) <code>{e.tool}</code> 를 실행하려고 해요.
          </p>
          <p className="approval-input">{e.input}</p>
        </>
      )}
      <div className="confirm-actions">
        <button className="approve-yes" disabled={busy} onClick={() => decide('allow')}>
          허용
        </button>
        <button className="confirm-yes" disabled={busy} onClick={() => decide('reject')}>
          거부
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </article>
  );
}
