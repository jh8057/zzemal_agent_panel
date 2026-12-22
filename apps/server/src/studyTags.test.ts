import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { MAX_TAGS, STARTER_TAGS, StudyStore } from './study.js';
import { studyHistory } from './studyHistory.js';
import { EventStore } from './events.js';

const MIN = 60_000;
const at = (h: number, m = 0, day = 17) => new Date(2026, 11, day, h, m); // 17 Dec 2026 is a Thursday
function setup() {
  let t = at(9).getTime();
  const now = () => new Date(t);
  const study = new StudyStore(':memory:', now);
  return { now, study, set: (d: Date) => void (t = d.getTime()) };
}

describe('activity tags', () => {
  it('starts with the starter tags, none picked, and keeps the picked one for the next run', () => {
    const { study, set } = setup();
    expect(study.tags()).toEqual(STARTER_TAGS);
    expect(study.summary()).toMatchObject({ tag: null, todayTags: [] });
    study.start(); // works without a tag
    set(at(9, 10));
    study.stop();
    study.setTag('개발');
    study.start();
    set(at(9, 40));
    study.stop();
    expect(study.tag()).toBe('개발');
    study.start();
    set(at(10));
    expect(study.summary().todayTags).toEqual([{ tag: '개발', ms: 50 * MIN }, { tag: null, ms: 10 * MIN }]);
  });

  it('splits the running time at a switch without ending the run or the break count', () => {
    const { study, set, now } = setup();
    study.setTag('개발');
    study.start();
    set(at(9, 30));
    study.setTag('글쓰기');
    set(at(9, 50));
    const s = study.summary();
    expect(s).toMatchObject({ state: 'running', tag: '글쓰기', runMs: 50 * MIN, segmentMs: 50 * MIN, todayMs: 50 * MIN });
    expect(s.todayTags).toEqual([{ tag: '개발', ms: 30 * MIN }, { tag: '글쓰기', ms: 20 * MIN }]);
    const h = studyHistory(study, new EventStore(':memory:', now), at(0), at(0), now());
    expect(h.days[0].runs).toHaveLength(1);
    expect(h.days[0].runs[0].tags).toEqual(s.todayTags);
    // A real pause still restarts the break count.
    study.pause();
    set(at(10));
    study.start();
    set(at(10, 5));
    expect(study.summary().segmentMs).toBe(5 * MIN);
  });

  it('fixes the running time when the tag is changed right after the start', () => {
    const { study, set } = setup();
    study.setTag('개발');
    study.start();
    set(new Date(at(9).getTime() + 30_000));
    study.setTag('책읽기');
    set(at(9, 20));
    expect(study.summary().todayTags).toEqual([{ tag: '책읽기', ms: 20 * MIN }]);
  });

  it('keeps recorded time when a tag is removed, and gives this week from Monday', () => {
    const { study, set, now } = setup();
    study.record(at(20, 0, 13), at(21, 0, 13), '개발'); // Sunday, last week
    study.record(at(20, 0, 14), at(21, 0, 14), '개발'); // Monday
    study.setTag('개발');
    study.start();
    set(at(9, 30));
    expect(study.removeTag('개발')).toBe(true);
    set(at(9, 40));
    expect(study.tags()).not.toContain('개발');
    expect(study.summary()).toMatchObject({ state: 'running', tag: null, todayTags: [{ tag: '개발', ms: 30 * MIN }, { tag: null, ms: 10 * MIN }] });
    const h = studyHistory(study, new EventStore(':memory:', now), at(0, 0, 1), at(0, 0, 2), now());
    expect(h.week).toEqual({ from: '2026-12-14', to: '2026-12-17', tags: [{ tag: '개발', ms: 90 * MIN }, { tag: null, ms: 10 * MIN }] });
  });

  it('adds a tag column to an older database and does not bring removed starter tags back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'panel-tags-'));
    const path = join(dir, 'panel.sqlite');
    try {
      const old = new DatabaseSync(path);
      old.exec(`CREATE TABLE study_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, started TEXT NOT NULL, stopped TEXT);
        CREATE TABLE study_segments (id INTEGER PRIMARY KEY AUTOINCREMENT, run INTEGER NOT NULL, start TEXT NOT NULL, "end" TEXT);`);
      old.prepare('INSERT INTO study_runs (started, stopped) VALUES (?, ?)').run(at(8).toISOString(), at(8, 30).toISOString());
      old.prepare('INSERT INTO study_segments (run, start, "end") VALUES (1, ?, ?)').run(at(8).toISOString(), at(8, 30).toISOString());
      old.close();

      const first = new StudyStore(path, () => at(9));
      expect(first.summary()).toMatchObject({ todayMs: 30 * MIN, todayTags: [{ tag: null, ms: 30 * MIN }], tags: STARTER_TAGS });
      for (const t of STARTER_TAGS) first.removeTag(t);
      first.close();
      const again = new StudyStore(path, () => at(9));
      expect(again.tags()).toEqual([]);
      again.close();
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it('picks, adds and removes tags over the API, and refuses bad ones', async () => {
    const { study, now } = setup();
    const app = createApp({ now, study, sweepMs: 0 });
    const call = (method: string, path: string, body?: unknown) =>
      app.request(`/api/study/${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

    expect(await (await call('PUT', 'tag', { tag: '개발' })).json()).toMatchObject({ tag: '개발' });
    expect((await call('PUT', 'tag', { tag: '수학' })).status).toBe(404);
    expect((await call('PUT', 'tag', {})).status).toBe(400);
    expect(await (await call('PUT', 'tag', { tag: null })).json()).toMatchObject({ tag: null });

    expect((await (await call('POST', 'tags', { name: '  면접   준비 ' })).json()).tags).toEqual([...STARTER_TAGS, '면접 준비']);
    expect(await (await call('POST', 'tags', { name: '면접 준비' })).json()).toMatchObject({ error: 'exists' });
    for (const name of ['', '  ', 'a'.repeat(21), 3]) expect((await call('POST', 'tags', { name })).status).toBe(400);
    for (let i = study.tags().length; i < MAX_TAGS; i++) study.addTag(`태그 ${i}`);
    expect(await (await call('POST', 'tags', { name: '하나 더' })).json()).toMatchObject({ error: 'too_many' });

    expect((await (await call('DELETE', 'tags', { name: '면접 준비' })).json()).tags).not.toContain('면접 준비');
    expect((await call('DELETE', 'tags', { name: '면접 준비' })).status).toBe(404);
  });
});
