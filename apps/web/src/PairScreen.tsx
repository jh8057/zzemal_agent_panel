import { useState, type FormEvent } from 'react';
import { pair } from './api';

/** Shown instead of the panel until this iPad has entered the pairing code once. */
export function PairScreen({ onPaired }: { onPaired: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await pair(code);
      onPaired();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div className="pair-screen">
      <form className="pair-card" onSubmit={submit} aria-label="패널 연결">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Agent <em>Panel</em>
        </span>
        <h1>이 기기 연결하기</h1>
        <p className="hint">Mac의 <code>.env</code>에 있는 페어링 코드를 한 번만 입력하면 돼요.</p>
        <input
          className="pair-input"
          type="password"
          inputMode="text"
          autoComplete="one-time-code"
          aria-label="페어링 코드"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoFocus
        />
        <button className="pair-button" type="submit" disabled={busy || !code.trim()}>
          {busy ? '확인 중' : '연결'}
        </button>
        {error && (
          <p className="pair-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
