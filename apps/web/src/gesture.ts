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
  /** Sub-pixel leftovers, carried to the next event so slow moves and scrolls are neither lost nor doubled. */
  private rest = { mx: 0, my: 0, sx: 0, sy: 0 };

  constructor(private speed = 1.6, private scrollSpeed = 1) {}

  down(id: number, x: number, y: number, time: number): TrackpadInput[] {
    if (this.touches.size === 0) {
      this.startedAt = time;
      this.travel = 0;
      this.fingers = 0;
      this.rest = { mx: 0, my: 0, sx: 0, sy: 0 };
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
    if (this.touches.size === 1) {
      const out = this.take('mx', 'my', dx * this.speed, dy * this.speed);
      return out ? [{ t: 'move', ...out }] : [];
    }
    // Two fingers: each finger reports its own move, so halve to scroll by the average.
    if (this.touches.size === 2) {
      const out = this.take('sx', 'sy', (dx / 2) * this.scrollSpeed, (dy / 2) * this.scrollSpeed);
      return out ? [{ t: 'scroll', ...out }] : [];
    }
    return [];
  }

  /** Adds to the leftovers and takes the whole pixels, or null when there are none yet. */
  private take(kx: 'mx' | 'sx', ky: 'my' | 'sy', dx: number, dy: number) {
    const x = this.rest[kx] + dx;
    const y = this.rest[ky] + dy;
    const out = { dx: Math.trunc(x), dy: Math.trunc(y) };
    this.rest[kx] = x - out.dx;
    this.rest[ky] = y - out.dy;
    return out.dx === 0 && out.dy === 0 ? null : out;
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
