import { useEffect } from 'react';
import type { AgentCard } from './api';

/** Cards from agents (`show_card`), on top of every tab. Tap to close; they also close on their own. */
export function AgentCards({ cards, dismiss, autoHideMs = 60_000 }: { cards: AgentCard[]; dismiss: (id: number) => void; autoHideMs?: number }) {
  useEffect(() => {
    const timers = cards.map((c) => setTimeout(() => dismiss(c.id), autoHideMs));
    return () => timers.forEach(clearTimeout);
  }, [cards, dismiss, autoHideMs]);

  if (cards.length === 0) return null;
  return (
    <div className="agent-cards">
      {cards.map((c) => (
        <button key={c.id} className={`agent-card level-${c.level}`} aria-label={`카드 ${c.title}`} onClick={() => dismiss(c.id)}>
          <span className="agent-card-agent">{c.agent}</span>
          <strong>{c.title}</strong>
          {c.lines.map((line, i) => (
            <span key={i}>{line}</span>
          ))}
        </button>
      ))}
    </div>
  );
}
