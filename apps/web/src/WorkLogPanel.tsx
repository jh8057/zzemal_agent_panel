import { useEffect, useRef, useState } from 'react';
import { fetchWorkLog, type WorkLog } from './api';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; log: WorkLog };

/**
 * The AI work log for a range as Markdown, ready to paste into a portfolio: copy it, or save it as a .md file.
 * Copying falls back to selecting the text when the clipboard API is missing (plain http on the LAN).
 */
export type WorkRange = { label: string; from: string; to: string };

const two = (n: number) => String(n).padStart(2, '0');
const key = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * Ranges the work log offers: the month shown on the calendar (up to today), then this week and last week
 * (Monday to Sunday, this week up to today) for a weekly retro.
 */
export function workLogRanges(month: Date, today: Date): WorkRange[] {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const monday = addDays(day, -((day.getDay() + 6) % 7));
  const monthEnd = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  return [
    { label: `${month.getMonth() + 1}월`, from: key(month), to: key(monthEnd > day ? day : monthEnd) },
    { label: '이번 주', from: key(monday), to: key(day) },
    { label: '지난 주', from: key(addDays(monday, -7)), to: key(addDays(monday, -1)) },
  ];
}

export function WorkLogPanel({ ranges, onClose }: { ranges: WorkRange[]; onClose: () => void }) {
  const [pick, setPick] = useState(0);
  const { from, to } = ranges[Math.min(pick, ranges.length - 1)];
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [copied, setCopied] = useState<'ok' | 'manual' | null>(null);
  const text = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let alive = true;
    setLoad({ state: 'loading' });
    setCopied(null);
    fetchWorkLog(from, to)
      .then((log) => alive && setLoad({ state: 'ready', log }))
      .catch((err: Error) => alive && setLoad({ state: 'error', message: err.message }));
    return () => {
      alive = false;
    };
  }, [from, to]);

  const copy = async (markdown: string) => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(markdown);
      setCopied('ok');
    } catch {
      text.current?.select();
      setCopied(document.execCommand?.('copy') ? 'ok' : 'manual');
    }
  };

  return (
    <section className="worklog" aria-label="AI 작업 기록">
      <div className="worklog-head">
        <h3>AI 작업 기록</h3>
        <span className="worklog-range">
          {from} ~ {to}
        </span>
        <button className="worklog-close" aria-label="닫기" onClick={onClose}>
          ×
        </button>
      </div>
      {ranges.length > 1 && (
        <div className="worklog-ranges" role="group" aria-label="기간">
          {ranges.map((r, i) => (
            <button key={r.label} aria-pressed={i === pick} onClick={() => setPick(i)}>
              {r.label}
            </button>
          ))}
        </div>
      )}
      {load.state === 'loading' && <p className="placeholder">불러오는 중…</p>}
      {load.state === 'error' && <p className="placeholder error">{load.message}</p>}
      {load.state === 'ready' && (
        <>
          <textarea ref={text} className="worklog-text" aria-label="마크다운" readOnly value={load.log.markdown} />
          <div className="worklog-actions">
            <button onClick={() => void copy(load.log.markdown)}>복사</button>
            <a
              className="worklog-save"
              href={`data:text/markdown;charset=utf-8,${encodeURIComponent(load.log.markdown)}`}
              download={`ai-work-${from}-${to}.md`}
            >
              파일로 저장
            </a>
            {copied && (
              <span className="worklog-status" role="status">
                {copied === 'ok' ? '복사했어요' : '글을 선택해 뒀어요. 길게 눌러 복사해 주세요.'}
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
