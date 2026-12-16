import { describe, expect, it } from 'vitest';
import { seedDemo } from './demo.js';
import { EventStore } from './events.js';
import { startOfDay, StudyStore } from './study.js';

describe('seedDemo', () => {
  it('fills a week of study runs and two AI sessions today', () => {
    const now = new Date(2026, 11, 17, 15, 0);
    const events = new EventStore(':memory:', () => now);
    const study = new StudyStore(':memory:', () => now);
    seedDemo(events, study, now);

    const s = study.summary(events.since(startOfDay(now).toISOString()));
    expect(s.state).toBe('idle');
    expect(s.week.map((d) => d.ms / 60_000)).toEqual([95, 140, 0, 180, 75, 120, 50]);
    expect(s.todayMs).toBe(50 * 60_000);
    expect(s.ai.sessions).toBe(2);
    expect(s.ai.todayMs).toBe(24 * 60_000);
    expect(events.list(50).some((e) => e.kind === 'prompt')).toBe(true);
  });

  it('keeps everything inside today just after midnight', () => {
    const now = new Date(2026, 11, 17, 0, 20);
    const events = new EventStore(':memory:', () => now);
    const study = new StudyStore(':memory:', () => now);
    seedDemo(events, study, now);

    const s = study.summary(events.since(startOfDay(now).toISOString()));
    expect(s.todayMs).toBe(0);
    expect(events.list(50).every((e) => Date.parse(e.time) >= startOfDay(now).getTime() && Date.parse(e.time) <= now.getTime())).toBe(true);
  });
});
