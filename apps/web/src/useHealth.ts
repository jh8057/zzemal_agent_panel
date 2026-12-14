import { useEffect, useState } from 'react';

export type ServerState = 'checking' | 'online' | 'offline';

/** Polls the panel server's health endpoint. */
export function useHealth(intervalMs = 15000): ServerState {
  const [state, setState] = useState<ServerState>('checking');

  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const res = await fetch('/api/health');
        const body = res.ok ? await res.json() : null;
        if (alive) setState(body?.ok ? 'online' : 'offline');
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
  }, [intervalMs]);

  return state;
}
