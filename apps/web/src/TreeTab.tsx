import { useEffect, useRef, useState } from 'react';
import { fetchHistory, type StudyHistory } from './api';
import { dayKey } from './useNow';
import { duration, goalLabel, type LiveStudy } from './useStudy';
import { totalMinutes, LEAVES_PER_TEN, type TreeDay } from './tree';
import type { Tree, TreeData } from './treeScene';

const MIN = 60_000;

/** Whole minutes per day of the month up to today, with today's count taken from the running timer. */
export function treeDays(history: StudyHistory, today: string, todayMs = 0): TreeDay[] {
  return history.days
    .filter((d) => d.date <= today)
    .map((d) => ({ date: d.date, minutes: Math.floor((d.date === today ? Math.max(d.ms, todayMs) : d.ms) / MIN) }));
}

/** What the tree showed last, per month, so coming back shows it growing by what was studied since. */
const lastSeen = new Map<string, number>();

/** 순공 나무: this month's study as a 3D 감나무. Leaves for every ten minutes, a 감 for each day that reached the goal. */
export function TreeTab({ study = null }: { study?: LiveStudy | null }) {
  const today = study?.week.at(-1)?.date ?? dayKey(new Date());
  const [back, setBack] = useState(0);
  const [y, m] = today.split('-').map(Number);
  const first = new Date(y, m - 1 - back, 1);
  const month = dayKey(first);
  const [load, setLoad] = useState<{ month: string; history?: StudyHistory; error?: string } | null>(null);

  useEffect(() => {
    let alive = true;
    const [year, mon] = month.split('-').map(Number);
    fetchHistory(month, dayKey(new Date(year, mon, 0)))
      .then((history) => alive && setLoad({ month, history }))
      .catch((err: Error) => alive && setLoad((old) => (old?.month === month && old.history ? old : { month, error: err.message })));
    return () => {
      alive = false;
    };
  }, [month, today, study?.state]);

  const history = load?.month === month ? load.history : undefined;
  const error = load?.month === month ? load.error : undefined;
  // null from the timer means the goal was cleared; only a missing one falls back to the loaded records.
  const goalMs = (study?.goalMs === undefined ? history?.goalMs : study.goalMs) ?? null;
  const goal = goalMs ? goalMs / MIN : null;
  const days = history ? treeDays(history, today, study?.todayMs) : null;
  const minutes = days ? totalMinutes(days) : 0;
  const fruit = days && goal ? days.filter((d) => d.minutes >= goal).length : 0;

  const stage = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const tree = useRef<Tree | null>(null);
  const shownMonth = useRef('');
  const [scene, setScene] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [replay, setReplay] = useState<{ minutes: number; fruit: number } | null>(null);

  // The scene opens once, with the first month that loads; later data goes in through `set`.
  const data = useRef<TreeData | null>(null);
  data.current = days && { days, goal };
  const hasData = days !== null;
  const opened = useRef(false);
  if (hasData) opened.current = true;
  const canOpen = opened.current;
  useEffect(() => {
    if (!canOpen || !data.current) return;
    let alive = true;
    const start = data.current;
    const startMonth = month;
    import('./treeScene')
      .then(({ createTree }) => {
        if (!alive) return;
        return createTree(stage.current!, tag.current!, start, lastSeen.get(startMonth) ?? totalMinutes(start.days), {
          onReplay: (r) => alive && setReplay(r),
          label: (d) => `${Number(d.date.slice(5, 7))}월 ${Number(d.date.slice(8))}일 · ${duration(d.minutes * MIN)}`,
          onError: () => alive && setScene('failed'),
        });
      })
      .then((t) => {
        if (!t) return;
        if (!alive) return t.destroy();
        tree.current = t;
        shownMonth.current = startMonth;
        setScene('ready');
      })
      .catch(() => alive && setScene('failed'));
    return () => {
      alive = false;
      tree.current?.destroy();
      tree.current = null;
    };
    // `month` is only read for the first picture.
  }, [canOpen]);

  // New leaves come every ten minutes, so the running timer must not wake the tree each second.
  const version = days && `${month}/${goal}/${Math.floor(minutes / 10)}/${fruit}`;
  useEffect(() => {
    if (scene !== 'ready' || !data.current) return;
    const total = totalMinutes(data.current.days);
    const from = shownMonth.current === month ? undefined : (lastSeen.get(month) ?? total);
    shownMonth.current = month;
    tree.current?.set(data.current, from);
    lastSeen.set(month, total);
  }, [scene, version, month]);

  const move = (n: number) => {
    tree.current?.stop();
    setBack((b) => Math.max(0, b + n));
  };
  const shown = replay ?? { minutes, fruit };
  const message = error
    ? error
    : scene === 'failed'
      ? '3D 화면을 열지 못했어요. 새로고침해 주세요.'
      : !days || scene === 'loading'
        ? '나무를 불러오는 중…'
        : minutes < 10
          ? back
            ? '이달에는 공부 기록이 없어요.'
            : '10분 공부하면 첫 잎이 나와요.'
          : null;

  return (
    <div className={days ? 'tree-stage' : 'tree-stage waiting'} ref={stage}>
      <div className="tree-top">
        <div className="month-nav">
          <button aria-label="이전 달" onClick={() => move(1)}>‹</button>
          <h2>
            {first.getFullYear()}년 {first.getMonth() + 1}월
          </h2>
          <button aria-label="다음 달" disabled={back === 0} onClick={() => move(-1)}>›</button>
        </div>
        {days && (
          <p className="tree-total" aria-label="이달의 나무">
            <strong>{duration(shown.minutes * MIN)}</strong>
            <span>{goal ? `감 ${shown.fruit}개` : '하루 목표를 정하면 감이 열려요'}</span>
          </p>
        )}
      </div>
      {/* Filled in and moved by the scene. */}
      <div className="tree-tag" ref={tag} role="status" />
      {message && <p className={`tree-message${error || scene === 'failed' ? ' error' : ''}`}>{message}</p>}
      <div className="tree-foot">
        <p>10분마다 잎 {LEAVES_PER_TEN}장{goalMs ? `, 목표 ${goalLabel(goalMs)}을 채운 날에는 감 하나` : ''}</p>
        <button disabled={scene !== 'ready' || minutes < 10} onClick={() => (replay ? tree.current?.stop() : tree.current?.replay())}>
          {replay ? '멈추기' : '처음부터 보기'}
        </button>
      </div>
    </div>
  );
}
