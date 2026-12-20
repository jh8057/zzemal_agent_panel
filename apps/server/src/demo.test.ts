import { describe, expect, it } from 'vitest';
import { seedDemo } from './demo.js';
import { EventStore } from './events.js';
import { aiWindowStart, startOfDay, StudyStore } from './study.js';
import { studyHistory } from './studyHistory.js';

describe('seedDemo', () => {
  it('fills a week of study runs and two AI sessions today', () => {
    const now = new Date(2026, 11, 17, 15, 0);
    const events = new EventStore(':memory:', () => now);
    const study = new StudyStore(':memory:', () => now);
    seedDemo(events, study, now);

    const s = study.summary(events.since(aiWindowStart(now)));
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

    const s = study.summary(events.since(aiWindowStart(now)));
    expect(s.todayMs).toBe(0);
    expect(events.list(50).every((e) => Date.parse(e.time) >= startOfDay(now).getTime() && Date.parse(e.time) <= now.getTime())).toBe(true);
  });

  it('gives the 기록 tab declared AI sessions on past days', () => {
    const now = new Date(2026, 11, 17, 15, 0);
    const events = new EventStore(':memory:', () => now);
    const study = new StudyStore(':memory:', () => now);
    seedDemo(events, study, now);

    const h = studyHistory(study, events, new Date(2026, 11, 15), new Date(2026, 11, 16), now);
    expect(h.days[0].ai).toMatchObject({ ms: 70 * 60_000, sessions: 1 });
    expect(h.days[0].ai.declared[0]).toMatchObject({ title: '포트폴리오 README 정리', summary: '설치 방법, 스크린샷, 구조 그림을 추가했어요.' });
    expect(h.days[1].ai.declared[0].title).toBe('공부 기록 탭 설계');
    expect(h.streak).toEqual({ current: 4, longest: 4 });
    expect(h.goalMs).toBe(120 * 60_000);
  });
});
