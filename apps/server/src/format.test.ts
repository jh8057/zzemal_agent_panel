import { describe, expect, it } from 'vitest';
import { duration, goalLabel, hm, weekday } from './format.js';

const MIN = 60_000;

describe('format', () => {
  it('writes durations, goals and clock times in Korean', () => {
    expect(duration(59_000)).toBe('0분');
    expect(duration(45 * MIN)).toBe('45분');
    expect(duration(125 * MIN)).toBe('2시간 5분');
    expect(duration(120 * MIN)).toBe('2시간 0분');
    expect(goalLabel(120 * MIN)).toBe('2시간');
    expect(goalLabel(90 * MIN)).toBe('1시간 30분');
    expect(goalLabel(30 * MIN)).toBe('30분');
    expect(hm(new Date(2026, 11, 21, 9, 5).toISOString())).toBe('09:05');
  });
});

describe('weekday', () => {
  it('names the weekday of a day key', () => {
    expect(weekday('2026-12-21')).toBe('월');
    expect(weekday('2026-12-27')).toBe('일');
    expect(weekday('2027-01-01')).toBe('금');
  });
});
