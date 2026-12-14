import { useEffect, useState } from 'react';
import type { ActivityEvent } from './api';

export type StreamState = 'connecting' | 'live' | 'reconnecting';

const MAX = 200;

/** Newest first; an event with a known id replaces the old row. */
export function mergeEvent(list: ActivityEvent[], e: ActivityEvent): ActivityEvent[] {
  const i = list.findIndex((x) => x.id === e.id);
  if (i >= 0) return list.map((x, j) => (j === i ? e : x));
  return [e, ...list].sort((a, b) => b.id - a.id).slice(0, MAX);
}

/** Live activity from the server's SSE stream. EventSource reconnects on its own. */
export function useActivity(url = '/api/events/stream') {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [state, setState] = useState<StreamState>('connecting');

  useEffect(() => {
    const source = new EventSource(url);
    source.addEventListener('snapshot', (m) => {
      setEvents((JSON.parse((m as MessageEvent).data) as ActivityEvent[]).slice(0, MAX));
      setState('live');
    });
    source.addEventListener('event', (m) => {
      setEvents((list) => mergeEvent(list, JSON.parse((m as MessageEvent).data) as ActivityEvent));
    });
    source.onerror = () => setState('reconnecting');
    return () => source.close();
  }, [url]);

  return { events, state };
}
