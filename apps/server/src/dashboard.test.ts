import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';

describe('dashboard API', () => {
  it('returns schedule, builds and records (fake data)', async () => {
    const now = new Date('2026-12-15T00:00:00Z');
    const body = await (await createApp({ now: () => now }).request('/api/dashboard')).json();
    expect(body.schedule).toHaveLength(3);
    expect(body.builds.map((b: { status: string }) => b.status)).toEqual(['ok', 'ok', 'error']);
    expect(body.builds[0].finishedAt).toBe('2026-12-14T17:00:00.000Z');
    expect(body.records).toMatchObject({ count: 12 });
  });
});
