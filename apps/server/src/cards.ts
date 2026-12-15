export type CardLevel = 'info' | 'ok' | 'warn' | 'error';

/** A card an agent shows on the iPad with `show_card`. */
export type Card = { id: number; time: string; agent: string; title: string; lines: string[]; level: CardLevel };

/** In-process fan-out of cards to connected iPads (not stored: the activity log keeps the record). */
export class CardBus {
  private listeners = new Set<(card: Card) => void>();
  private nextId = 1;

  constructor(private now: () => Date = () => new Date()) {}

  show(card: Omit<Card, 'id' | 'time'>): Card {
    const full: Card = { id: this.nextId++, time: this.now().toISOString(), ...card };
    for (const fn of this.listeners) fn(full);
    return full;
  }

  subscribe(fn: (card: Card) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
