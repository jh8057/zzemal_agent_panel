import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { seedDemoRoutines } from './demo.js';
import { Pairing } from './pairing.js';
import { MAX_ROUTINES, parseRoutineInput, RoutineStore, type RoutineList } from './routines.js';

const json = (body: unknown, method = 'POST') => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
/** 2026-12-14 is a Monday. */
const day = (d: number, h = 12) => new Date(2026, 11, d, h);
const workout = { title: '홈트', perWeek: 2, remindAt: '19:00' };

describe('parseRoutineInput', () => {
  it('cleans the title and treats a missing reminder as none', () => {
    expect(parseRoutineInput({ title: '  책   읽기 ', perWeek: 7 })).toEqual({ ok: true, title: '책 읽기', perWeek: 7, remindAt: null });
  });

  it('refuses a bad title, count or time', () => {
    for (const bad of [null, { ...workout, title: ' ' }, { ...workout, title: 'x'.repeat(41) }, { ...workout, perWeek: 0 }, { ...workout, perWeek: 8 }, { ...workout, perWeek: 1.5 }, { ...workout, remindAt: '24:00' }, { ...workout, remindAt: '9:00' }]) {
      expect(parseRoutineInput(bad)).toMatchObject({ ok: false });
    }
  });
});

describe('RoutineStore', () => {
  it('starts with the owner\'s three routines', () => {
    expect(new RoutineStore(':memory:').list().routines.map((r) => [r.title, r.perWeek])).toEqual([['홈트', 2], ['책 읽기', 7], ['다이어리 쓰기', 7]]);
  });

  it('follows a twice-a-week routine through the week and starts over on Monday', () => {
    let now = day(14);
    const s = new RoutineStore(':memory:', () => now, [workout]);
    const get = () => s.list().routines[0]!;
    expect(get()).toMatchObject({ state: 'due', count: 0 });
    expect(get().days.map((d) => d.date)).toEqual(['14', '15', '16', '17', '18', '19', '20'].map((d) => `2026-12-${d}`));

    now = day(19); // Saturday: two days left, both needed
    expect(get().state).toBe('last');
    expect(s.check(get().id, '2026-12-19', true)).toBe('ok');
    expect(get()).toMatchObject({ state: 'done', count: 1 });

    now = day(20, 23); // Sunday belongs to the same week
    expect(get()).toMatchObject({ state: 'last', count: 1 });
    s.check(get().id, '2026-12-16', true); // a forgotten Wednesday
    expect(get()).toMatchObject({ state: 'met', count: 2 });
    s.check(get().id, '2026-12-16', false);
    expect(get()).toMatchObject({ state: 'last', count: 1 });

    now = day(21, 0);
    expect(get()).toMatchObject({ state: 'due', count: 0 });
  });

  it('checks only the last 7 days, never the future', () => {
    const s = new RoutineStore(':memory:', () => day(16), [workout]);
    const { id } = s.list().routines[0]!;
    expect(s.check(id, '2026-12-10', true)).toBe('ok');
    expect(s.check(id, '2026-12-09', true)).toBe('bad_date');
    expect(s.check(id, '2026-12-17', true)).toBe('bad_date');
    expect(s.check(id, 'x', true)).toBe('bad_date');
    expect(s.check(99, '2026-12-16', true)).toBe('not_found');
  });

  it('stops at the maximum number of routines', () => {
    const s = new RoutineStore(':memory:', undefined, Array.from({ length: MAX_ROUTINES }, () => workout));
    expect(s.add(workout)).toBe(false);
  });
});

describe('seedDemoRoutines', () => {
  it('fills only past days of this week', () => {
    const s = new RoutineStore(':memory:', () => day(17));
    seedDemoRoutines(s);
    expect(s.list().routines.map((r) => r.count)).toEqual([1, 2, 2]);
    expect(s.list().routines.every((r) => r.state !== 'done')).toBe(true);
  });
});

describe('routines API', () => {
  it('adds, changes, checks and deletes, answering with the list each time', async () => {
    const app = createApp({ routines: new RoutineStore(':memory:', () => day(16), []), sweepMs: 0 });
    const call = async (path: string, init?: RequestInit) => {
      const res = await app.request(`/api/routines${path}`, init);
      return { status: res.status, body: (await res.json()) as RoutineList };
    };
    const added = await call('', json(workout));
    expect(added.status).toBe(201);
    const { id } = added.body.routines[0]!;
    expect((await call(`/${id}`, json({ ...workout, perWeek: 3 }, 'PUT'))).body.routines[0]).toMatchObject({ perWeek: 3 });
    expect((await call(`/${id}/days/2026-12-16`, json({ done: true }, 'PUT'))).body.routines[0]).toMatchObject({ state: 'done', count: 1 });
    expect((await call('')).body).toMatchObject({ today: '2026-12-16', routines: [{ count: 1 }] });
    expect((await call(`/${id}/days/2026-12-17`, json({ done: true }, 'PUT'))).status).toBe(400);
    expect((await call(`/${id}/days/2026-12-16`, json({}, 'PUT'))).status).toBe(400);
    expect((await call(`/${id}`, { method: 'DELETE' })).body.routines).toEqual([]);
    expect((await call(`/${id}`, { method: 'DELETE' })).status).toBe(404);
  });

  it('says why a routine is refused, and needs pairing', async () => {
    const res = await createApp({ sweepMs: 0 }).request('/api/routines', json({ ...workout, title: '' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ message: '루틴 이름을 적어 주세요' });
    expect((await createApp({ pairing: new Pairing('secret-code'), sweepMs: 0 }).request('/api/routines')).status).toBe(401);
  });
});
