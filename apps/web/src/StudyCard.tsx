import type { CSSProperties } from 'react';
import type { LiveStudy } from './useStudy';
import { clock, duration, goalLabel } from './useStudy';
import { useJustStarted } from './Effects';
import { TenMinuteBlocks, useTenMinuteMark } from './TenMinutes';
import { StudyTagPicker, StudyTagSelect, tagText } from './StudyTags';
import { BREAK_AFTER_MS, BREAK_CHOICES } from './BreakNudge';

const STATE_LABEL = { idle: '대기', running: '순공 중', paused: '일시정지' } as const;

/**
 * Today next to yesterday, for the timer card: "어제 50분" until today passes it, then "어제보다 10분 더".
 * Null when yesterday had no 순공.
 */
export function vsYesterday(todayMs: number, yesterdayMs: number): string | null {
  if (yesterdayMs < 60_000) return null;
  const more = todayMs - yesterdayMs;
  return more >= 60_000 ? `어제보다 ${duration(more)} 더` : `어제 ${duration(yesterdayMs)}`;
}

/** Goals the card offers, in minutes. */
export const GOAL_CHOICES = [60, 90, 120, 180, 240, 300, 360];

/** Today's progress toward the daily goal, and a picker to set or clear it. */
function StudyGoal({ study }: { study: LiveStudy }) {
  const goal = study.goalMs ?? null;
  const pct = goal ? Math.min(100, Math.floor((study.todayMs / goal) * 100)) : 0;
  const done = goal !== null && study.todayMs >= goal;
  const breakMin = study.breakMs === undefined ? BREAK_AFTER_MS / 60_000 : study.breakMs === null ? 0 : Math.round(study.breakMs / 60_000);
  return (
    <div className={`study-goal${done ? ' done' : ''}`}>
      {goal !== null && (
        <>
          <span
            className="goal-bar"
            role="progressbar"
            aria-label="오늘 목표"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            style={{ '--pct': `${pct}%` } as CSSProperties}
          />
          <span className="goal-text">{done ? `목표 ${goalLabel(goal)} 달성` : `목표 ${goalLabel(goal)} · ${pct}% · 남은 ${duration(goal - study.todayMs)}`}</span>
        </>
      )}
      <label className="goal-pick">
        <span>하루 목표</span>
        <select
          value={goal === null ? '' : String(Math.round(goal / 60_000))}
          disabled={study.busy}
          onChange={(e) => void study.setGoal(e.target.value === '' ? null : Number(e.target.value))}
        >
          <option value="">없음</option>
          {[...new Set([...GOAL_CHOICES, ...(goal ? [Math.round(goal / 60_000)] : [])])]
            .sort((a, b) => a - b)
            .map((m) => (
              <option key={m} value={m}>
                {goalLabel(m * 60_000)}
              </option>
            ))}
        </select>
      </label>
      <label className="goal-pick">
        <span>쉬는 시간 알림</span>
        <select
          value={String(breakMin)}
          disabled={study.busy}
          onChange={(e) => void study.setBreak(Number(e.target.value))}
        >
          {[...new Set([...BREAK_CHOICES, breakMin])]
            .sort((a, b) => a - b)
            .map((m) => (
              <option key={m} value={m}>
                {m === 0 ? '끔' : `${m}분마다`}
              </option>
            ))}
        </select>
      </label>
    </div>
  );
}

/** 시작 / 계속, 일시정지 and 정지, whichever fit the timer's state. */
function StudyActions({ study }: { study: LiveStudy }) {
  const { state, busy } = study;
  return (
    <div className="study-actions">
      {state !== 'running' && (
        <button className="study-start" disabled={busy} onClick={() => void study.act('start')}>
          {state === 'paused' ? '계속' : '시작'}
        </button>
      )}
      {state === 'running' && (
        <button className="study-pause" disabled={busy} onClick={() => void study.act('pause')}>
          일시정지
        </button>
      )}
      {state !== 'idle' && (
        <button className="study-stop" disabled={busy} onClick={() => void study.act('stop')}>
          정지
        </button>
      )}
    </div>
  );
}

/** Start/pause/stop for the 순공 timer, with the current run and today's total. */
export function StudyCard({ study }: { study: LiveStudy | null }) {
  const mark = useTenMinuteMark(study ? study.runMs : null, study?.state === 'running');
  const started = useJustStarted(study?.state);
  if (!study) return null;
  const { state } = study;
  // The week ends with today, so yesterday is the one before it.
  const yesterday = study.week.length >= 2 ? vsYesterday(study.todayMs, study.week[study.week.length - 2].ms) : null;
  const byTag = tagText(study.todayTags);
  return (
    <section className={`study-card study-${state}${started ? ' starting' : ''}`} aria-label="순공 타이머">
      <div className="study-head">
        <h2>순공 타이머</h2>
        <span className="study-state">{STATE_LABEL[state]}</span>
      </div>
      <p className="study-clock" aria-live="off">{clock(study.runMs)}</p>
      {state !== 'idle' && (
        <div className="study-blocks">
          <TenMinuteBlocks ms={study.runMs} live={state === 'running'} stamp={mark !== null} label="이번 회차" />
          {mark !== null && (
            <span className="ten-mark" role="status" key={mark}>
              {mark}분 달성
            </span>
          )}
        </div>
      )}
      {study.breakNudge !== null && (
        <div className="break-nudge" role="region" aria-label="쉬는 시간 알림">
          <p>
            <strong>{duration(study.breakNudge * 60_000)}</strong> 쉬지 않고 공부했어요. 5~10분 쉬고 오면 더 오래 갈 수 있어요.
          </p>
          <button className="break-pause" disabled={study.busy} onClick={() => void study.act('pause')}>
            쉬기
          </button>
          <button className="break-dismiss" onClick={study.dismissBreak}>
            계속할게요
          </button>
        </div>
      )}
      <StudyTagPicker study={study} />
      <StudyActions study={study} />
      <p className="study-today">
        오늘 순공 <strong>{duration(study.todayMs)}</strong> · AI 세션 <strong>{duration(study.ai.todayMs)}</strong>
        {yesterday && <small className="study-vs"> · {yesterday}</small>}
        {byTag && <small className="study-by-tag">{byTag}</small>}
      </p>
      <StudyGoal study={study} />
      {study.error && <p className="study-error" role="alert">{study.error}</p>}
    </section>
  );
}

const DAY_LABEL = ['일', '월', '화', '수', '목', '금', '토'];

/** Dashboard strip: today's 순공 and AI session time, with the last 7 days as small bars and the timer's buttons. `mark`: minutes just reached. */
export function StudyStrip({ study, mark = null }: { study: LiveStudy | null; mark?: number | null }) {
  const started = useJustStarted(study?.state);
  if (!study || study.week.length === 0) return null;
  const max = Math.max(...study.week.map((d) => d.ms), 60 * 60_000);
  return (
    <section className={`study-strip study-${study.state}${started ? ' starting' : ''}`} aria-label="스터디 메이트">
      <div className="strip-stat strip-study">
        <span className="strip-label">
          {study.state === 'running' ? '순공 중' : '오늘 순공'}
          <StudyTagSelect study={study} />
        </span>
        {mark !== null && (
          <span className="ten-mark" role="status" key={mark}>
            {mark}분 달성
          </span>
        )}
        <strong>{study.state === 'running' ? clock(study.runMs) : duration(study.todayMs)}</strong>
        {study.state === 'running' && <span className="strip-sub">오늘 {duration(study.todayMs)}</span>}
        {study.goalMs ? <StripGoal todayMs={study.todayMs} goalMs={study.goalMs} /> : null}
      </div>
      <StudyActions study={study} />
      <div className="strip-stat strip-ai">
        <span className="strip-label">AI 세션</span>
        <strong>{duration(study.ai.todayMs)}</strong>
        <span className="strip-sub">
          {study.ai.sessions}회{study.ai.open ? ` · 진행 중 ${study.ai.open}` : ''}
        </span>
      </div>
      <ol className="week-bars" aria-label="최근 7일 순공">
        {study.week.map((d, i) => {
          const day = DAY_LABEL[new Date(`${d.date}T00:00:00`).getDay()];
          return (
            <li key={d.date} className={i === study.week.length - 1 ? 'today' : undefined} aria-label={`${day} ${duration(d.ms)}`}>
              <span className="bar" style={{ height: `${Math.max(4, (d.ms / max) * 100)}%` }} />
              <span className="bar-day" aria-hidden="true">{day}</span>
            </li>
          );
        })}
      </ol>
      {study.error && <p className="study-error" role="alert">{study.error}</p>}
    </section>
  );
}

/** Dashboard: today's progress toward the daily goal, as a thin bar and a short line. */
function StripGoal({ todayMs, goalMs }: { todayMs: number; goalMs: number }) {
  const pct = Math.min(100, Math.floor((todayMs / goalMs) * 100));
  const done = todayMs >= goalMs;
  return (
    <span className={`strip-goal${done ? ' done' : ''}`}>
      <span
        className="goal-bar"
        role="progressbar"
        aria-label="오늘 목표"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        style={{ '--pct': `${pct}%` } as CSSProperties}
      />
      <span className="strip-sub">{done ? `목표 ${goalLabel(goalMs)} 달성` : `목표 ${goalLabel(goalMs)} · ${pct}%`}</span>
    </span>
  );
}
