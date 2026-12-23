import type { HistoryDay } from './api';
import { useTenMinuteMark } from './TenMinutes';
import { DayGrid } from './DayGrid';
import { useNow } from './useNow';
import { StudyStrip } from './StudyCard';
import { RoutineStrip } from './RoutineCard';
import { useMondayReport, WeekReportLine } from './WeekReport';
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

type Props = { study?: LiveStudy | null; routines?: LiveRoutines | null; today?: HistoryDay | null; onOpenReport?: () => void };

/** The idle screen: a large clock beside today's study, the day as a ten-minute planner, and today's routines. */
export function DashboardTab({ study = null, routines = null, today = null, onOpenReport }: Props) {
  const now = useNow();
  const lastWeek = useMondayReport(study?.week.at(-1)?.date);
  const mark = useTenMinuteMark(study ? study.runMs : null, study?.state === 'running');
  const minute = Math.floor(now.getTime() / 60_000) * 60_000;
  return (
    <div className="dashboard">
      <section className="clock" aria-label="시계">
        <span className="clock-date">{date(now)}</span>
        <time className="clock-time" dateTime={now.toISOString()}>
          {pad(now.getHours())}:{pad(now.getMinutes())}
        </time>
        {lastWeek ? <WeekReportLine week={lastWeek} onOpen={onOpenReport} /> : <span className="clock-greeting">{greeting(now.getHours())}</span>}
      </section>
      <StudyStrip study={study} mark={mark} />
      {today && <DayGrid day={today} title="오늘 하루" now={minute} stamp={mark !== null} />}
      {routines && <RoutineStrip routines={routines} now={now} />}
    </div>
  );
}
