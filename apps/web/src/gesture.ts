/** What the iPad sends to the panel server's trackpad socket (mirrors the server's InputEvent). */
export type TrackpadInput =
  | { t: 'move'; dx: number; dy: number }
  | { t: 'click'; button: 'left' | 'right' }
  | { t: 'scroll'; dx: number; dy: number }
  | { t: 'text'; text: string }
  | { t: 'key'; key: string }
  | { t: 'shortcut'; combo: string };

export const TAP_MAX_MS = 250;
export const TAP_MAX_TRAVEL = 8;

type Touch = { x: number; y: number };

/**
 * Turns touches on the pad into trackpad input, like a Mac trackpad:
 * one finger moves the pointer, two fingers scroll, a quick tap clicks (two-finger tap = right click).
 */
export class Gesture {
  private touches = new Map<number, Touch>();
  private startedAt = 0;
  private travel = 0;
  private fingers = 0;

  constructor(private speed = 1.6, private scrollSpeed = 1) {}

  down(id: number, x: number, y: number, time: number): TrackpadInput[] {
    if (this.touches.size === 0) {
      this.startedAt = time;
      this.travel = 0;
      this.fingers = 0;
    }
    this.touches.set(id, { x, y });
    this.fingers = Math.max(this.fingers, this.touches.size);
    return [];
  }

  move(id: number, x: number, y: number): TrackpadInput[] {
    const prev = this.touches.get(id);
    if (!prev) return [];
    const dx = x - prev.x;
    const dy = y - prev.y;
    this.touches.set(id, { x, y });
    this.travel += Math.hypot(dx, dy);
    if (dx === 0 && dy === 0) return [];
    if (this.touches.size === 1) return [{ t: 'move', dx: Math.round(dx * this.speed), dy: Math.round(dy * this.speed) }];
    // Two fingers: each finger reports its own move, so halve to scroll by the average.
    if (this.touches.size === 2) {
      return [{ t: 'scroll', dx: Math.round((dx / 2) * this.scrollSpeed), dy: Math.round((dy / 2) * this.scrollSpeed) }];
    }
    return [];
  }

  up(id: number, time: number): TrackpadInput[] {
    if (!this.touches.delete(id) || this.touches.size > 0) return [];
    const quick = time - this.startedAt <= TAP_MAX_MS && this.travel <= TAP_MAX_TRAVEL;
    if (!quick || this.fingers > 2) return [];
    return [{ t: 'click', button: this.fingers === 2 ? 'right' : 'left' }];
  }

  cancel(id: number) {
    this.touches.delete(id);
    // A cancelled touch never counts as a tap.
    this.travel = Number.POSITIVE_INFINITY;
  }
}
