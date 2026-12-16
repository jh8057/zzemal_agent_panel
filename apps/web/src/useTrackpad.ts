import { useCallback, useEffect, useRef, useState } from 'react';
import type { TrackpadInput } from './gesture';

export type Pointer = { x: number; y: number; width: number; height: number };
export type TrackpadState = 'connecting' | 'open' | 'closed';

/** The trackpad socket, open only while the component using it is mounted. Reconnects after a drop. */
export function useTrackpad(path = '/api/trackpad', retryMs = 2000) {
  const [state, setState] = useState<TrackpadState>('connecting');
  const [pointer, setPointer] = useState<Pointer | null>(null);
  const socket = useRef<WebSocket | null>(null);

  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${location.host}${path}`);
      socket.current = ws;
      setState('connecting');
      ws.onopen = () => alive && setState('open');
      ws.onmessage = (m) => {
        const msg = JSON.parse(String(m.data)) as { t: string } & Partial<Pointer>;
        if (msg.t === 'pointer' && alive) setPointer({ x: msg.x!, y: msg.y!, width: msg.width!, height: msg.height! });
      };
      ws.onclose = () => {
        if (!alive) return;
        setState('closed');
        retry = setTimeout(connect, retryMs);
      };
    };
    connect();
    return () => {
      alive = false;
      clearTimeout(retry);
      socket.current?.close();
      socket.current = null;
    };
  }, [path, retryMs]);

  const send = useCallback((input: TrackpadInput) => {
    const ws = socket.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(input));
  }, []);

  return { state, pointer, send };
}
