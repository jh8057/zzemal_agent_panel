import { useEffect, useState } from 'react';
import { fetchHistory, type StudyHistory, type TagTotal } from './api';
import { sumTags, TagBars } from './StudyTags';
import { dayKey } from './useNow';
import { duration, goalLabel } from './useStudy';

export type WeekSummary = {
  /** Monday and Sunday of last week, YYYY-MM-DD. */
  from: string;
  to: string;
  ms: number;
  /** 순공 of the week before, for the comparison. */
  previousMs: number;
  /** Monday first. `met` is against the daily goal as set now. */
  days: { date: string; ms: number; met: boolean }[];
  studied: number;
  goalMs: number | null;
  goalDays: number;
  tags: TagTotal[];
};

const parseKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const shift = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];

export const isMonday = (today: string) => parseKey(today).getDay() === 1;

/** The two weeks (Monday to Sunday) before the week `today` is in: last week and the one it is compared with. */
export function reportRange(today: string): { from: string; to: string } {
  const day = parseKey(today);
  const monday = shift(day, -((day.getDay() + 6) % 7));
  return { from: dayKey(shift(monday, -14)), to: dayKey(shift(monday, -1)) };
}

/** Sums up last week from the history of `reportRange`. */
export function summarizeWeek(history: StudyHistory): WeekSummary {
  const total = (days: { ms: number }[]) => days.reduce((sum, d) => sum + d.ms, 0);
  const week = history.days.slice(-7);
  const goalMs = history.goalMs ?? null;
  const days = week.map(({ date, ms }) => ({ date, ms, met: goalMs !== null && ms >= goalMs }));
  return {
    from: days[0].date,
    to: days[6].date,
    ms: total(days),
    previousMs: total(history.days.slice(0, -7)),
    days,
    studied: days.filter((d) => d.ms > 0).length,
    goalMs,
    goalDays: days.filter((d) => d.met).length,
    tags: sumTags(week.flatMap((d) => d.tags ?? [])),
  };
}

async function fetchWeek(today: string): Promise<WeekSummary> {
  const { from, to } = reportRange(today);
  const history = await fetchHistory(from, to);
  if (history.days.length !== 14) throw new Error('지난주 기록을 못 불러왔어요');
  return summarizeWeek(history);
}

/** "그 전주보다 1시간 10분 더" / "… 덜", or null when the week before had no 순공. */
export function vsWeekBefore(ms: number, previousMs: number): string | null {
  if (previousMs < 60_000) return null;
  const diff = ms - previousMs;
  if (Math.abs(diff) < 60_000) return '그 전주와 비슷해요';
  return `그 전주보다 ${duration(Math.abs(diff))} ${diff > 0 ? '더' : '덜'}`;
}

/**
 * Last week for the Dashboard, on Mondays only: null on other days, until it loads, and when last week had no 순공.
 * A failed load is tried again after `retryMs`.
 */
export function useMondayReport(today: string | undefined, retryMs = 60_000): WeekSummary | null {
  const [loaded, setLoaded] = useState<{ today: string; week: WeekSummary } | null>(null);
  useEffect(() => {
    if (!today || !isMonday(today)) return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      fetchWeek(today)
        .then((week) => alive && setLoaded({ today, week }))
        .catch(() => {
          if (alive) retry = setTimeout(load, retryMs);
        });
    };
    load();
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [today, retryMs]);
  return loaded && loaded.today === today && loaded.week.ms >= 60_000 ? loaded.week : null;
}

/** Dashboard, Mondays: last week in one line where the greeting is. A tap opens the report. */
export function WeekReportLine({ week, onOpen }: { week: WeekSummary; onOpen?: () => void }) {
  return (
    <button className="week-line" onClick={onOpen}>
      지난주 순공 <strong>{duration(week.ms)}</strong>
      {week.goalMs !== null && ` · 목표 ${week.goalDays}일 달성`} <span aria-hidden="true">›</span>
    </button>
  );
}

const monthDay = (key: string) => parseKey(key).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });

/** 기록 tab: last week's 순공, day by day and by activity tag, with the days that reached the goal. */
export function WeekReportPanel({ today, onClose }: { today: string; onClose: () => void }) {
  const [load, setLoad] = useState<{ week?: WeekSummary; error?: string }>({});
  useEffect(() => {
    let alive = true;
    setLoad({});
    fetchWeek(today)
      .then((week) => alive && setLoad({ week }))
      .catch((err: Error) => alive && setLoad({ error: err.message }));
    return () => {
      alive = false;
    };
  }, [today]);
  const { week, error } = load;
  return (
    <section className="worklog week-report" aria-label="지난주 리포트">
      <div className="worklog-head">
        <h3>지난주 리포트</h3>
        {week && (
          <span className="worklog-range">
            {monthDay(week.from)} ~ {monthDay(week.to)}
          </span>
        )}
        <button className="worklog-close" aria-label="닫기" onClick={onClose}>
          ×
        </button>
      </div>
      {error && <p className="placeholder error">{error}</p>}
      {!week && !error && <p className="placeholder">불러오는 중…</p>}
      {week && (week.ms > 0 ? <WeekReportBody week={week} /> : <p className="day-empty">지난주에는 순공 기록이 없어요.</p>)}
    </section>
  );
}

function WeekReportBody({ week }: { week: WeekSummary }) {
  const max = Math.max(...week.days.map((d) => d.ms), 60 * 60_000);
  const compared = vsWeekBefore(week.ms, week.previousMs);
  return (
    <>
      <p className="week-total">
        <strong>{duration(week.ms)}</strong>
        {compared && <span>{compared}</span>}
      </p>
      <ol className="week-days" aria-label="요일별 순공">
        {week.days.map((d, i) => (
          <li key={d.date} aria-label={`${WEEKDAYS[i]} ${duration(d.ms)}${d.met ? ' 목표 달성' : ''}`}>
            <span className="week-met" aria-hidden="true">
              {d.met && '✓'}
            </span>
            <span className={d.met ? 'week-bar met' : 'week-bar'} style={{ height: `${(d.ms / max) * 100}px` }} />
            <span className="week-ms">{d.ms > 0 ? `${Math.floor(d.ms / 60_000)}분` : '·'}</span>
            <span>{WEEKDAYS[i]}</span>
          </li>
        ))}
      </ol>
      <dl className="history-stats">
        <div>
          <dt>공부한 날</dt>
          <dd>
            {week.studied}일 <small>하루 평균 {duration(week.ms / week.studied)}</small>
          </dd>
        </div>
        {week.goalMs !== null && (
          <div>
            <dt>목표 {goalLabel(week.goalMs)} 달성</dt>
            <dd>{week.goalDays}일</dd>
          </div>
        )}
      </dl>
      <TagBars title="태그별" tags={week.tags} />
    </>
  );
}
