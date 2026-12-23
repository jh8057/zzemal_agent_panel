import { useEffect, useRef, useState } from 'react';
import { fetchMedia, pressMedia, setVolume, type MediaKey, type MediaState } from './api';

const KEYS: { key: MediaKey; icon: string; label: string }[] = [
  { key: 'previous', icon: '⏮', label: '이전 곡' },
  { key: 'play', icon: '⏯', label: '재생·일시정지' },
  { key: 'next', icon: '⏭', label: '다음 곡' },
];

/**
 * Music and volume on the Mac: a 0 to 100 slider and play / pause, previous and next.
 * The slider sends the level once it rests for `delayMs`, so a drag is one or two requests, not dozens.
 */
export function MediaCard({ delayMs = 250 }: { delayMs?: number }) {
  const [state, setState] = useState<MediaState | null>(null);
  const [level, setLevel] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** True while the slider has a level the server has not answered yet, so a late answer does not jump it back. */
  const pending = useRef(false);

  useEffect(() => {
    let alive = true;
    fetchMedia()
      .then((s) => {
        if (!alive) return;
        setState(s);
        setLevel(s.volume);
      })
      .catch((err: Error) => alive && setError(err.message));
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const answer = (s: MediaState) => {
    setState(s);
    if (!pending.current) setLevel(s.volume);
    setError(null);
  };
  const fail = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  const slide = (value: number) => {
    setLevel(value);
    pending.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      pending.current = false;
      setVolume(value).then(answer, fail);
    }, delayMs);
  };

  const press = (key: MediaKey) => void pressMedia(key).then(answer, fail);

  return (
    <section className="media-card" aria-label="음악·음량">
      <div className="media-keys">
        {KEYS.map((k) => (
          <button key={k.key} aria-label={k.label} title={k.label} onClick={() => press(k.key)}>
            {k.icon}
          </button>
        ))}
      </div>
      <label className="media-volume">
        <span aria-hidden="true">{level === 0 || state?.muted ? '🔇' : '🔊'}</span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          aria-label="음량"
          value={level ?? 0}
          disabled={level === null}
          onChange={(e) => slide(Number(e.target.value))}
        />
        <span className="media-level">{level ?? '–'}</span>
      </label>
      {error ? (
        <p className="media-note error">{error}</p>
      ) : (
        state?.note && <p className="media-note">{state.note}</p>
      )}
    </section>
  );
}
