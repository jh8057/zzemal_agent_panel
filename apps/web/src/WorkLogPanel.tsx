import { useEffect, useRef, useState } from 'react';
import { fetchWorkLog, type WorkLog } from './api';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; log: WorkLog };

/**
 * The AI work log for a range as Markdown, ready to paste into a portfolio: copy it, or save it as a .md file.
 * Copying falls back to selecting the text when the clipboard API is missing (plain http on the LAN).
 */
export function WorkLogPanel({ from, to, onClose }: { from: string; to: string; onClose: () => void }) {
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
