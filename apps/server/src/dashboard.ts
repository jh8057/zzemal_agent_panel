export type Dashboard = {
  schedule: { time: string; title: string }[];
  builds: { name: string; status: 'ok' | 'error'; duration: string; finishedAt: string }[];
  records: { count: number; topTag: string; last: string };
};

const ago = (now: Date, minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

/** Phase 1 dashboard data: fake. Build times are relative to `now`. */
export function fakeDashboard(now: Date): Dashboard {
  return {
    schedule: [
      { time: '10:00', title: '스탠드업' },
      { time: '14:00', title: '코드 리뷰' },
      { time: '19:00', title: '운동' },
    ],
    builds: [
      { name: 'agent-panel', status: 'ok', duration: '2분 14초', finishedAt: ago(now, 7 * 60) },
      { name: 'ai-dashboard', status: 'ok', duration: '4분 02초', finishedAt: ago(now, 6 * 60 + 30) },
      { name: 'esp32-lamp', status: 'error', duration: '1분 31초', finishedAt: ago(now, 6 * 60) },
    ],
    records: { count: 12, topTag: '#작업', last: '어제 23:10' },
  };
}
