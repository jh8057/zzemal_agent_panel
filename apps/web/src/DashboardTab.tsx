import { useNow } from './useNow';
import { StudyStrip } from './StudyCard';
import { RoutineStrip } from './RoutineCard';
import type { LiveStudy } from './useStudy';
import type { LiveRoutines } from './useRoutines';

const pad = (n: number) => String(n).padStart(2, '0');
const date = (d: Date) => d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });

export function greeting(hour: number) {
  if (hour < 5) return '깊은 밤이에요';
  if (hour < 11) return '좋은 아침이에요';
  if (hour < 17) return '좋은 오후예요';
  if (hour < 21) return '좋은 저녁이에요';
  return '편안한 밤이에요';
}

/** The idle screen: a large clock, today's routines, and today's real study and AI time. No made-up cards. */
export function DashboardTab({ study = null, routines = null }: { study?: LiveStudy | null; routines?: LiveRoutines | null }) {
  const now = useNow();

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
      {routines && <RoutineStrip routines={routines} now={now} />}
      <StudyStrip study={study} />
    </div>
  );
}
