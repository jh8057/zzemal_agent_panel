import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActivityEvent, AgentCard } from './api';

export type StreamState = 'connecting' | 'live' | 'reconnecting';

export type Activity = {
  events: ActivityEvent[];
  state: StreamState;
  /** Id of the approval request that arrived most recently over the live stream (not from the snapshot). */
  newApproval: number | null;
  /** Cards from `show_card`, newest first (a few at most). */
  cards: AgentCard[];
  dismissCard: (id: number) => void;
};

const MAX = 200;

/** Newest first; an event with a known id replaces the old row. */
export function mergeEvent(list: ActivityEvent[], e: ActivityEvent): ActivityEvent[] {
  const i = list.findIndex((x) => x.id === e.id);
  if (i >= 0) return list.map((x, j) => (j === i ? e : x));
  return [e, ...list].sort((a, b) => b.id - a.id).slice(0, MAX);
}

/** Live activity from the server's SSE stream. EventSource reconnects on its own. */
export function useActivity(url = '/api/events/stream'): Activity {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [state, setState] = useState<StreamState>('connecting');
  const [newApproval, setNewApproval] = useState<number | null>(null);
  const [cards, setCards] = useState<AgentCard[]>([]);
  const waiting = useRef(new Set<number>());

  useEffect(() => {
    const source = new EventSource(url);
    source.addEventListener('snapshot', (m) => {
      const list = (JSON.parse((m as MessageEvent).data) as ActivityEvent[]).slice(0, MAX);
      // Approvals already waiting when we (re)connect do not count as new arrivals.
      waiting.current = new Set(list.filter((e) => e.status === 'waiting_approval').map((e) => e.id));
      setEvents(list);
      setState('live');
    });
    source.addEventListener('event', (m) => {
      const e = JSON.parse((m as MessageEvent).data) as ActivityEvent;
      if (e.status === 'waiting_approval') {
        if (!waiting.current.has(e.id)) {
          waiting.current.add(e.id);
          setNewApproval(e.id);
        }
      } else {
        waiting.current.delete(e.id);
      }
      setEvents((list) => mergeEvent(list, e));
    });
    source.addEventListener('card', (m) => {
      const card = JSON.parse((m as MessageEvent).data) as AgentCard;
      setCards((list) => [card, ...list].slice(0, 3));
    });
    source.onerror = () => setState('reconnecting');
    return () => source.close();
  }, [url]);

  const dismissCard = useCallback((id: number) => setCards((list) => list.filter((c) => c.id !== id)), []);
  return { events, state, newApproval, cards, dismissCard };
}
