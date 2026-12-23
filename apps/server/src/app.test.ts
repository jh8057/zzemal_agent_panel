import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { VERSION } from './version.js';

describe('panel server', () => {
  it('reports health', async () => {
    const fixed = new Date('2026-12-14T00:00:00Z');
    const app = createApp({ now: () => fixed });
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, version: VERSION, time: fixed.toISOString(), pairing: 'off' });
  });

  it('returns JSON 404 for unknown API routes', async () => {
    const res = await createApp().request('/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
});

describe('panel server with the web app', () => {
  const webRoot = 'src/__fixtures__/web';

  it('serves index.html for app routes', async () => {
    const res = await createApp({ webRoot }).request('/activity');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Agent Panel');
  });

  it('keeps JSON 404s for unknown API routes', async () => {
    const res = await createApp({ webRoot }).request('/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
});
