import { useEffect, useState } from 'react';
import { fetchPanel, runAction, type PanelButton, type ResultCard } from './api';
import { PanelIcon } from './PanelIcon';
import { StudyCard } from './StudyCard';
import { RoutineCard } from './RoutineCard';
import { MediaCard } from './MediaCard';
import type { LiveStudy } from './useStudy';
import type { LiveRoutines } from './useRoutines';

type Confirm = { button: PanelButton; message: string };

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; buttons: PanelButton[] };

export function PanelTab({
  study = null,
  routines = null,
  media = false,
}: { study?: LiveStudy | null; routines?: LiveRoutines | null; /** Shows the music and volume card. */ media?: boolean } = {}) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [card, setCard] = useState<ResultCard | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  useEffect(() => {
    let alive = true;
    fetchPanel()
      .then((buttons) => alive && setLoad({ state: 'ready', buttons }))
      .catch((err: Error) => alive && setLoad({ state: 'error', message: err.message }));
    return () => {
      alive = false;
    };
  }, []);

  const run = async (b: PanelButton, confirmed: boolean) => {
    setBusy(b.id);
    setConfirm(null);
    try {
      const result = await runAction(b.id, confirmed);
      if ('needsConfirm' in result) {
        setCard(null);
        setConfirm({ button: b, message: result.message });
      } else {
        setCard(result.card);
      }
    } catch (err) {
      setCard({ title: b.label, status: 'error', lines: [err instanceof Error ? err.message : String(err)] });
    } finally {
      setBusy(null);
    }
  };

  // Risky buttons ask first. The server enforces this too, and may ask for tools the iPad did not know were risky.
  const press = (b: PanelButton) => {
    if (b.risky) {
      setCard(null);
      setConfirm({ button: b, message: `${b.label}: 정말 실행할까요?` });
    } else {
      void run(b, false);
    }
  };

  if (load.state === 'loading') return <p className="placeholder">버튼을 불러오는 중…</p>;
  if (load.state === 'error') return <p className="placeholder error">{load.message}</p>;

  return (
    <div className="panel">
      <StudyCard study={study} />
      <div className="panel-side">
        {routines && <RoutineCard routines={routines} />}
        {media && <MediaCard />}
        {confirm && (
          <section className="result-card confirm-card" aria-label="실행 확인">
            <h2>{confirm.message}</h2>
            <div className="confirm-actions">
              <button className="confirm-yes" onClick={() => run(confirm.button, true)}>
                실행
              </button>
              <button className="confirm-no" onClick={() => setConfirm(null)}>
                취소
              </button>
            </div>
          </section>
        )}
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
      <div className="button-grid">
        {load.buttons.map((b) => (
          <button
            key={b.id}
            className={b.risky ? 'panel-button risky' : 'panel-button'}
            disabled={busy !== null || confirm !== null} aria-busy={busy === b.id} onClick={() => press(b)}>
            {b.icon && <PanelIcon icon={b.icon} />}
            <span className="panel-label">{b.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
