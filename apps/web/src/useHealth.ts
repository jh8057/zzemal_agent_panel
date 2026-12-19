import { useEffect, useState } from 'react';

/** `unpaired`: the server is up but wants the pairing code from this device. */
export type ServerState = 'checking' | 'online' | 'offline' | 'unpaired';

/** Polls the panel server's health endpoint. The second value checks again right away (after pairing). */
export function useHealth(intervalMs = 15000): [ServerState, () => void] {
  const [state, setState] = useState<ServerState>('checking');
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const res = await fetch('/api/health');
        const body = res.ok ? await res.json() : null;
        if (alive) setState(!body?.ok ? 'offline' : body.pairing === 'needed' ? 'unpaired' : 'online');
      } catch {
        if (alive) setState('offline');
      }
    };
    check();
    const timer = setInterval(check, intervalMs);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [intervalMs, nonce]);

  return [state, () => setNonce((n) => n + 1)];
}
