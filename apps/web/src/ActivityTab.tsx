import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { decideApproval, type ActivityEvent, type EventStatus } from './api';
import {
  buildTurns,
  digest,
  elapsed,
  splitAgent,
  stepRaw,
  stepTitle,
  summarizeSessions,
  turnState,
  WORK_LABEL,
  type SessionSummary,
  type Turn,
  type TurnState,
} from './conversation';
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

/** Edited files shown before "+N". */
const VISIBLE_FILES = 6;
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
        {/* Several approvals scroll in their own box, so say how many are waiting. */}
        {approvals.length > 1 && <span className="stream-wait">승인 대기 {approvals.length}개</span>}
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
        <div className="activity-body">
          {/* Each column scrolls on its own under its heading, so the page itself never scrolls (R33). */}
          <section className="talk-col sessions-col" aria-label="세션">
            <h2 className="section-title">
              <span>세션</span>
              <span className="section-count">{sessions.length}</span>
            </h2>
            <div className="sessions col-scroll">
              {sessions.map((s) => (
                <SessionCard key={s.group} s={s} now={now} />
              ))}
            </div>
          </section>

          <section className="talk-col talk">
            <h2 className="section-title">
              <span>대화</span>
              <span className="section-count">{Math.min(turns.length, MAX_TURNS)}</span>
            </h2>
            <ol className="feed col-scroll" aria-label="대화">
              {turns.slice(0, MAX_TURNS).map((t) => (
                <TurnCard key={t.key} t={t} now={now} />
              ))}
            </ol>
          </section>
        </div>
      )}
    </div>
  );
}

function SessionCard({ s, now }: { s: SessionSummary; now: number }) {
  const { who, project } = splitAgent(s.agent);
  const doing = s.state === 'done' ? s.turn.reply?.input : s.current ? stepTitle(s.current) : undefined;
  return (
    <article className={`session state-${s.state}`} aria-label={`세션 ${s.agent}`}>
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
  const [showSteps, setShowSteps] = useState(false);
  const state = turnState(t, now);
  const { who, project } = splitAgent(t.agent);
  const d = digest(t, now);
  const started = t.prompt?.time ?? t.steps[0]?.time ?? t.reply?.time ?? t.lastTime;
  const current = state === 'working' || state === 'waiting' ? t.steps[t.steps.length - 1] : undefined;
  const extraFiles = d.files.length - VISIBLE_FILES;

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

      {current && (
        <p className={`turn-now state-${state}`}>
          <span className="turn-now-label">{state === 'waiting' ? '기다리는 중' : '지금'}</span>
          {stepTitle(current)}
        </p>
      )}

      {t.steps.length > 0 && (
        <div className="digest" aria-label="작업 요약">
          <div className="digest-stats">
            <span className="stat stat-time">
              <span className="stat-n">{elapsed(d.elapsedMs)}</span>
              <span className="stat-l">{state === 'working' ? '진행' : '소요'}</span>
            </span>
            {d.counts.map((c) => (
              <span key={c.kind} className={`stat stat-${c.kind}`}>
                <span className="stat-n">{c.n}</span>
                <span className="stat-l">{WORK_LABEL[c.kind]}</span>
              </span>
            ))}
          </div>

          {d.files.length > 0 && (
            <div className="digest-files">
              <span className="digest-label">고친 파일</span>
              <span className="file-chips">
                {d.files.slice(0, VISIBLE_FILES).map((f) => (
                  <span key={f} className="file-chip">{f}</span>
                ))}
                {extraFiles > 0 && <span className="file-chip more">+{extraFiles}</span>}
              </span>
            </div>
          )}

          {d.problems.length > 0 && (
            <ul className="digest-problems" aria-label="문제">
              {d.problems.slice(-3).map((p) => (
                <li key={p.id}>
                  <strong>{stepTitle(p)}</strong> {p.error}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {t.reply && <Message className="msg msg-reply" label="답변" text={t.reply.input} />}

      {t.steps.length > 0 && (
        <>
          <button className="steps-toggle" aria-expanded={showSteps} onClick={() => setShowSteps((v) => !v)}>
            {showSteps ? '단계 접기' : `단계 ${t.steps.length}개 모두 보기`}
          </button>
          {showSteps && (
            <ol className="step-list" aria-label="진행 단계">
              {t.steps.map((s) => (
                <Step key={s.id} e={s} />
              ))}
            </ol>
          )}
        </>
      )}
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
  const notice = e.kind === 'notice';
  const raw = stepRaw(e);
  const outcome =
    e.status === 'error' ? e.error : e.status === 'running' || e.status === 'waiting_approval' ? STEP_LABEL[e.status] : e.result;
  return (
    <li className={`step status-${e.status}${notice ? ' step-notice' : ''}`}>
      <span className="step-dot" aria-hidden="true" />
      <span className="step-main">
        <span className="step-text">{stepTitle(e)}</span>
        {raw && <code className="step-raw">{raw}</code>}
        {outcome && !notice && <span className="step-outcome">{outcome}</span>}
      </span>
      <span className="step-side">
        <span className="step-tool">{notice ? '알림' : toolTag(e.tool)}</span>
        <span className="step-time">{duration(e.durationMs)}</span>
      </span>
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
