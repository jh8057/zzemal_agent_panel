import { useEffect, useState } from 'react';
import { fetchPanel, runAction, type PanelButton, type ResultCard } from './api';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; buttons: PanelButton[] };

export function PanelTab() {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [card, setCard] = useState<ResultCard | null>(null);

  useEffect(() => {
    let alive = true;
    fetchPanel()
      .then((buttons) => alive && setLoad({ state: 'ready', buttons }))
      .catch((err: Error) => alive && setLoad({ state: 'error', message: err.message }));
    return () => {
      alive = false;
    };
  }, []);

  const press = async (b: PanelButton) => {
    setBusy(b.id);
    try {
      setCard((await runAction(b.id)).card);
    } catch (err) {
      setCard({ title: b.label, status: 'error', lines: [err instanceof Error ? err.message : String(err)] });
    } finally {
      setBusy(null);
    }
  };

  if (load.state === 'loading') return <p className="placeholder">버튼을 불러오는 중…</p>;
  if (load.state === 'error') return <p className="placeholder error">{load.message}</p>;

  return (
    <div className="panel">
      <div className="button-grid">
        {load.buttons.map((b) => (
          <button key={b.id} className="panel-button" disabled={busy !== null} aria-busy={busy === b.id} onClick={() => press(b)}>
            {b.icon && <span className="panel-icon" aria-hidden="true">{b.icon}</span>}
            <span>{b.label}</span>
          </button>
        ))}
      </div>
      {card && (
        <section className={`result-card result-${card.status}`} aria-label="실행 결과" aria-live="polite">
          <h2>{card.title}</h2>
          <ul>
            {card.lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
