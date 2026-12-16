import { useEffect, useState, type CSSProperties } from 'react';
import { fetchDashboard, type Dashboard } from './api';
import { useNow } from './useNow';
import { StudyStrip } from './StudyCard';
import type { LiveStudy } from './useStudy';

const pad = (n: number) => String(n).padStart(2, '0');
const date = (d: Date) => d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });

export function greeting(hour: number) {
  if (hour < 5) return '깊은 밤이에요';
  if (hour < 11) return '좋은 아침이에요';
  if (hour < 17) return '좋은 오후예요';
  if (hour < 21) return '좋은 저녁이에요';
  return '편안한 밤이에요';
}

export function DashboardTab({ refreshMs = 5 * 60_000, study = null }: { refreshMs?: number; study?: LiveStudy | null }) {
  const now = useNow();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchDashboard()
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError(null);
        })
        .catch((err: Error) => alive && setError(err.message));
    load();
    const t = setInterval(load, refreshMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [refreshMs]);

  return (
    <div className="dashboard">
      <section className="clock" aria-label="시계">
        <span className="clock-greeting">{greeting(now.getHours())}</span>
        <time className="clock-time" dateTime={now.toISOString()}>
          <span>{pad(now.getHours())}</span>
          <span className="clock-colon" aria-hidden="true">:</span>
          <span>{pad(now.getMinutes())}</span>
        </time>
        <span className="clock-minute" aria-hidden="true">
          <span style={{ width: `${((now.getSeconds() + 1) / 60) * 100}%` }} />
        </span>
        <span className="clock-date">{date(now)}</span>
      </section>
      <StudyStrip study={study} />
      {error && !data && <p className="placeholder error">{error}</p>}
      {data && (
        <div className="dash-grid">
          <section className="dash-card" aria-label="오늘 일정" style={{ '--i': 0 } as CSSProperties}>
            <h2>오늘 일정</h2>
            <ul>
              {data.schedule.map((s) => (
                <li key={`${s.time}-${s.title}`}>
                  <span className="dash-time">{s.time}</span> {s.title}
                </li>
              ))}
            </ul>
          </section>
          <section className="dash-card" aria-label="지난밤 빌드" style={{ '--i': 1 } as CSSProperties}>
            <h2>지난밤 빌드</h2>
            <ul>
              {data.builds.map((b) => (
                <li key={b.name} className={`build build-${b.status}`}>
                  <span className="build-mark" aria-hidden="true">{b.status === 'ok' ? '✓' : '✗'}</span> {b.name}
                  <span className="dash-time"> {b.status === 'ok' ? '성공' : '실패'} · {b.duration}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="dash-card" aria-label="기록 요약" style={{ '--i': 2 } as CSSProperties}>
            <h2>기록 요약</h2>
            <ul>
              <li>이번 주 기록 {data.records.count}개</li>
              <li>가장 많은 태그: {data.records.topTag}</li>
              <li>마지막 기록: {data.records.last}</li>
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
