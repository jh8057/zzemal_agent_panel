import { describe, expect, it } from 'vitest';
import { Gesture } from './gesture';

describe('Gesture', () => {
  it('moves the pointer with one finger, scaled', () => {
    const g = new Gesture(2);
    g.down(1, 100, 100, 0);
    expect(g.move(1, 110, 95)).toEqual([{ t: 'move', dx: 20, dy: -10 }]);
    expect(g.move(1, 110, 95)).toEqual([]);
    expect(g.up(1, 500)).toEqual([]);
  });

  it('clicks on a quick tap and right-clicks on a two-finger tap', () => {
    const g = new Gesture();
    g.down(1, 10, 10, 0);
    expect(g.up(1, 100)).toEqual([{ t: 'click', button: 'left' }]);

    g.down(1, 10, 10, 1000);
    g.down(2, 60, 10, 1010);
    expect(g.up(1, 1100)).toEqual([]);
    expect(g.up(2, 1120)).toEqual([{ t: 'click', button: 'right' }]);
  });

  it('does not click after a slow press or a drag', () => {
    const g = new Gesture();
    g.down(1, 10, 10, 0);
    expect(g.up(1, 600)).toEqual([]);
    g.down(1, 10, 10, 1000);
    g.move(1, 40, 10);
    expect(g.up(1, 1100)).toEqual([]);
  });

  it('scrolls with two fingers instead of moving', () => {
    const g = new Gesture();
    g.down(1, 10, 100, 0);
    g.down(2, 60, 100, 0);
    expect(g.move(1, 10, 80)).toEqual([{ t: 'scroll', dx: 0, dy: -10 }]);
    expect(g.move(2, 60, 80)).toEqual([{ t: 'scroll', dx: 0, dy: -10 }]);
    g.up(1, 900);
    expect(g.up(2, 900)).toEqual([]);
  });

  it('keeps sub-pixel scrolls, the same both ways', () => {
    const total = (dir: 1 | -1) => {
      const g = new Gesture();
      g.down(1, 10, 100, 0);
      g.down(2, 60, 100, 0);
      let dy = 0;
      for (let i = 1; i <= 20; i++) {
        for (const [id, x] of [[1, 10], [2, 60]] as const) {
          for (const out of g.move(id, x, 100 + dir * i)) if (out.t === 'scroll') dy += out.dy;
        }
      }
      return dy;
    };
    expect(total(1)).toBe(20);
    expect(total(-1)).toBe(-20);
  });

  it('never clicks after a cancelled touch or with three fingers', () => {
    const g = new Gesture();
    g.down(1, 10, 10, 0);
    g.down(2, 60, 10, 0);
    g.cancel(1);
    expect(g.up(2, 50)).toEqual([]);
    // The next touch is a fresh one and taps normally.
    g.down(3, 10, 10, 1000);
    expect(g.up(3, 1050)).toEqual([{ t: 'click', button: 'left' }]);

    const h = new Gesture();
    h.down(1, 0, 0, 0);
    h.down(2, 0, 0, 0);
    h.down(3, 0, 0, 0);
    h.up(1, 50);
    h.up(2, 50);
    expect(h.up(3, 50)).toEqual([]);
  });
});
