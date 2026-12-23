import { useEffect, useState } from 'react';
import { fetchHistory, type HistoryDay, type StudyHistory, type TagTotal } from './api';
import { duration, goalLabel } from './useStudy';
import { dayKey } from './useNow';
import { DayGrid } from './DayGrid';
import { TenMinuteBlocks } from './TenMinutes';
import { shownTags, sumTags, TagBars, tagText } from './StudyTags';
import { WeekReportPanel } from './WeekReport';
import { WorkLogPanel, workLogRanges } from './WorkLogPanel';

const two = (n: number) => String(n).padStart(2, '0');
const hm = (iso: string) => {
  const d = new Date(iso);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 0 (none) to 4 (2 hours or more), for the calendar shading. */
export function level(ms: number) {
  const m = ms / 60_000;
  if (m <= 0) return 0;
  if (m < 30) return 1;
  if (m < 60) return 2;
  if (m < 120) return 3;
  return 4;
}

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; history: StudyHistory };

type Props = {
  today?: Date;
  /** Opens with last week's report. */
  report?: boolean;
  /** The server's today (YYYY-MM-DD) for the report; this device's when missing. */
  reportToday?: string;
};

/** 공부 기록: a month calendar shaded by 순공, the streak, and each day's runs and AI sessions. */
export function HistoryTab({ today = new Date(), report = false, reportToday }: Props) {
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(() => dayKey(today));
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  // What is beside the calendar: the tapped day unless one of these is open.
  const [side, setSide] = useState<'log' | 'report' | null>(report ? 'report' : null);
  const toggle = (which: 'log' | 'report') => setSide((v) => (v === which ? null : which));

  useEffect(() => {
    let alive = true;
    const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    setLoad({ state: 'loading' });
    fetchHistory(dayKey(month), dayKey(last))
      .then((history) => alive && setLoad({ state: 'ready', history }))
      .catch((err: Error) => alive && setLoad({ state: 'error', message: err.message }));
    return () => {
      alive = false;
    };
  }, [month]);

  const move = (n: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + n, 1);
    setMonth(next);
    setSelected(dayKey(next.getMonth() === today.getMonth() && next.getFullYear() === today.getFullYear() ? today : next));
  };

  const history = load.state === 'ready' ? load.history : null;
  const days = history?.days ?? [];
  const total = days.reduce((sum, d) => sum + d.ms, 0);
  const studied = days.filter((d) => d.ms > 0).length;
  const goal = history?.goalMs ?? null;
  const met = (d: HistoryDay) => goal !== null && d.ms >= goal;
  const day = days.find((d) => d.date === selected);
  const monthTags = sumTags(days.flatMap((d) => d.tags ?? []));
  // 이번 주 belongs to today, so it shows only on the current month (it may start in the month before).
  const weekTags = month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth() ? (history?.week?.tags ?? []) : null;
  const tagged = shownTags(monthTags).length > 0 || shownTags(weekTags ?? []).length > 0;
  const blanks = month.getDay();
  const todayKey = dayKey(today);

  return (
    <div className="history">
      <div className="history-head">
        <div className="month-nav">
          <button aria-label="이전 달" onClick={() => move(-1)}>‹</button>
          <h2>
            {month.getFullYear()}년 {month.getMonth() + 1}월
          </h2>
          <button aria-label="다음 달" onClick={() => move(1)}>›</button>
          <button className="worklog-open" aria-pressed={side === 'report'} onClick={() => toggle('report')}>
            지난주 리포트
          </button>
          <button className="worklog-open" aria-pressed={side === 'log'} disabled={month > today} onClick={() => toggle('log')}>
            AI 작업 기록
          </button>
        </div>
        {history && (
          <dl className="history-stats" aria-label="이번 달 요약">
            <div>
              <dt>이번 달 순공</dt>
              <dd>{duration(total)}</dd>
            </div>
            <div>
              <dt>공부한 날</dt>
              <dd>
                {studied}일 {studied > 0 && <small>하루 평균 {duration(total / studied)}</small>}
              </dd>
            </div>
            {goal !== null && (
              <div>
                <dt>목표 {goalLabel(goal)} 달성</dt>
                <dd>{days.filter(met).length}일</dd>
              </div>
            )}
            <div>
              <dt>연속</dt>
              <dd>
                {history.streak.current}일 <small>최장 {history.streak.longest}일</small>
              </dd>
            </div>
          </dl>
        )}
      </div>

      {load.state === 'error' && <p className="placeholder error">{load.message}</p>}
      {load.state === 'loading' && <p className="placeholder">기록을 불러오는 중…</p>}

      {history && (
        <div className="history-body">
          <div className="calendar" role="grid" aria-label={`${month.getMonth() + 1}월 달력`}>
            {WEEKDAYS.map((w) => (
              <span key={w} className="cal-weekday" aria-hidden="true">
                {w}
              </span>
            ))}
            {Array.from({ length: blanks }, (_, i) => (
              <span key={`b${i}`} className="cal-blank" aria-hidden="true" />
            ))}
            {days.map((d) => (
              <button
                key={d.date}
                role="gridcell"
                aria-selected={d.date === selected}
                aria-label={`${Number(d.date.slice(8))}일 ${duration(d.ms)}${met(d) ? ' 목표 달성' : ''}`}
                className={`cal-day lv-${level(d.ms)}${met(d) ? ' goal-met' : ''}${d.date === todayKey ? ' today' : ''}${d.date === selected ? ' selected' : ''}`}
                onClick={() => {
                  setSelected(d.date);
                  setSide(null);
                }}
              >
                <span className="cal-num">{Number(d.date.slice(8))}</span>
                {d.ms > 0 && <span className="cal-ms">{Math.floor(d.ms / 60_000)}분</span>}
                {d.ai.ms > 0 && <span className="cal-ai" aria-hidden="true" />}
                {met(d) && (
                  <span className="cal-goal" aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>
            ))}
          </div>
          {side === 'report' ? (
            <WeekReportPanel today={reportToday ?? todayKey} onClose={() => setSide(null)} />
          ) : side === 'log' && month <= today ? (
            <WorkLogPanel key={dayKey(month)} ranges={workLogRanges(month, today)} onClose={() => setSide(null)} />
          ) : (
            <DayDetail day={day} />
          )}
          {tagged && (
            <div className="tag-totals">
              {weekTags && <TagBars title="이번 주" tags={weekTags} />}
              <TagBars title={`${month.getMonth() + 1}월`} tags={monthTags} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The tags of one run, by name only: "개발, 글쓰기". */
const runTags = (tags: TagTotal[] | undefined) =>
  shownTags(tags)
    .flatMap((t) => t.tag ?? [])
    .join(', ');

function DayDetail({ day }: { day: HistoryDay | undefined }) {
  if (!day) return <section className="day-detail" aria-label="하루 기록" />;
  const [y, m, d] = day.date.split('-').map(Number);
  const label = new Date(y, m - 1, d).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
  const byTag = tagText(day.tags);
  return (
    <section className="day-detail" aria-label="하루 기록">
      <h3>{label}</h3>
      <p className="day-total">
        순공 <strong>{duration(day.ms)}</strong> · AI 세션 <strong>{duration(day.ai.ms)}</strong>
        {day.ai.sessions > 0 && ` (${day.ai.sessions}회)`}
        {byTag && <small className="study-by-tag">{byTag}</small>}
      </p>
      {day.runs.length === 0 && day.ai.declared.length === 0 && <p className="day-empty">이날은 기록이 없어요.</p>}
      {(day.ms > 0 || day.ai.ms > 0) && <DayGrid day={day} title="하루 시간표" />}
      {day.runs.length > 0 && (
        <ul className="day-runs" aria-label="순공 회차">
          {day.runs.map((r) => (
            <li key={r.start}>
              <span className="run-time">
                {hm(r.start)}–{hm(r.end)}
              </span>
              {runTags(r.tags) && <span className="run-tag">{runTags(r.tags)}</span>}
              <TenMinuteBlocks ms={r.ms} label={`${hm(r.start)} 회차`} />
              <span className="run-len">{duration(r.ms)}</span>
            </li>
          ))}
        </ul>
      )}
      {day.ai.declared.length > 0 && (
        <ul className="day-sessions" aria-label="AI 세션">
          {day.ai.declared.map((s) => (
            <li key={`${s.id}-${s.started}`}>
              <span className="session-title">{s.title}</span>
              <span className="session-meta">
                {s.agent} · {hm(s.started)}–{s.ended ? hm(s.ended) : '진행 중'}
              </span>
              {s.summary && <span className="session-summary">{s.summary}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
