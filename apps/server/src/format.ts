/** Korean time formats shared by the MCP tools, cards and the work log (the iPad has the same ones in useStudy). */

const MIN = 60_000;
const two = (n: number) => String(n).padStart(2, '0');

/** "2시간 5분" / "12분" / "0분", for totals. */
export function duration(ms: number) {
  const m = Math.floor(ms / MIN);
  const h = Math.floor(m / 60);
  return h ? `${h}시간 ${m % 60}분` : `${m}분`;
}

/** Like `duration`, but whole hours drop the "0분": "2시간", "1시간 30분", "45분". For goals. */
export function goalLabel(ms: number) {
  const m = Math.floor(ms / MIN);
  return m >= 60 && m % 60 === 0 ? `${m / 60}시간` : duration(ms);
}

/** "09:05", local time of an ISO timestamp. */
export function hm(iso: string) {
  const d = new Date(iso);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** "화", the weekday of a YYYY-MM-DD day key (local date). */
export function weekday(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
}
