import { describe, expect, it } from 'vitest';
import { buildShape, growth, hangFruit, leafCount, MAX_LEAVES, totalMinutes, type TreeDay } from './tree';

const days = (...minutes: number[]): TreeDay[] => minutes.map((m, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, minutes: m }));

describe('순공 나무', () => {
  const shape = buildShape();

  it('adds four leaves for each whole ten minutes, up to a limit', () => {
    expect([0, 9, 10, 25, 120].map(leafCount)).toEqual([0, 0, 4, 8, 48]);
    expect(leafCount(1_000_000)).toBe(MAX_LEAVES);
    expect(shape.leaves).toHaveLength(MAX_LEAVES);
  });

  it('only gets bigger with more study', () => {
    const sizes = [0, 10, 60, 600, 3600, 9000].map(growth);
    expect(sizes[0]).toBe(0);
    expect(sizes.at(-1)).toBe(1);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
  });

  it('is the same tree every time', () => {
    expect(buildShape()).toEqual(shape);
  });

  it('opens leaves on branches that have grown by then', () => {
    shape.leaves.forEach((l, n) => {
      const g = growth((Math.floor(n / 4) + 1) * 10);
      expect(l.opens).toBeLessThanOrEqual(g + 1e-9);
    });
  });

  it('hangs one 감 for each day that reached the goal, when it was reached', () => {
    const month = days(50, 120, 0, 130, 119);
    const fruits = hangFruit(shape, month, 120);
    expect(fruits.map((f) => [f.date, f.from])).toEqual([['2026-12-02', 170], ['2026-12-04', 290]]);
    expect(new Set(fruits.map((f) => f.branch)).size).toBe(2);
    expect(totalMinutes(month)).toBe(419);
    expect(hangFruit(shape, month, null)).toEqual([]);
  });

  it('keeps earlier 감 where they are when a new one is added', () => {
    const before = hangFruit(shape, days(120, 150, 60), 120);
    const after = hangFruit(shape, days(120, 150, 130), 120);
    expect(after.slice(0, 2)).toEqual(before);
    expect(after).toHaveLength(3);
  });

  it('has room for a goal reached every day', () => {
    const fruits = hangFruit(shape, days(...Array(31).fill(60)), 60);
    expect(new Set(fruits.map((f) => f.branch)).size).toBe(31);
  });
});
