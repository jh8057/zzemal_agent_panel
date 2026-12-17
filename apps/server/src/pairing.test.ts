import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from './app.js';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSessionSecret, Pairing, readCookie, SESSION_COOKIE } from './pairing.js';
import { attachTrackpad, FakeInputReceiver } from './trackpad.js';

const pairWith = (app: ReturnType<typeof createApp>, code: unknown) =>
  app.request('/api/pair', { method: 'POST', body: JSON.stringify({ code }), headers: { 'content-type': 'application/json' } });

const cookieOf = (res: Response) => res.headers.get('set-cookie')!.split(';')[0];

describe('Pairing', () => {
  it('is off without a code and lets everything through', async () => {
    const app = createApp({ sweepMs: 0 });
    expect((await app.request('/api/study')).status).toBe(200);
    expect(await (await app.request('/api/health')).json()).toMatchObject({ pairing: 'off' });
  });

  it('blocks iPad routes until the right code is sent, then accepts the cookie', async () => {
    const app = createApp({ sweepMs: 0, pairing: new Pairing('123456') });
    for (const path of ['/api/study', '/api/panel', '/api/events', '/api/events/stream']) {
      const res = await app.request(path);
      expect(res.status, path).toBe(401);
      expect(await res.json()).toEqual({ error: 'not_paired' });
    }
    expect((await app.request('/api/actions/x', { method: 'POST' })).status).toBe(401);
    expect((await app.request('/api/approvals/1', { method: 'POST' })).status).toBe(401);
    expect(await (await app.request('/api/health')).json()).toMatchObject({ ok: true, pairing: 'needed' });

    expect((await pairWith(app, 'nope')).status).toBe(403);
    const ok = await pairWith(app, ' 123456 ');
    expect(ok.status).toBe(200);
    const setCookie = ok.headers.get('set-cookie')!;
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    const cookie = cookieOf(ok);
    expect((await app.request('/api/study', { headers: { cookie } })).status).toBe(200);
    expect(await (await app.request('/api/health', { headers: { cookie } })).json()).toMatchObject({ pairing: 'paired' });
    // A forged cookie does not count.
    expect((await app.request('/api/study', { headers: { cookie: `${SESSION_COOKIE}=forged` } })).status).toBe(401);
  });

  it('keeps Claude Code hooks on their own bearer token', async () => {
    const app = createApp({ sweepMs: 0, pairing: new Pairing('123456'), mcpToken: 't' });
    const res = await app.request('/api/hooks/claude', {
      method: 'POST',
      body: JSON.stringify({ hook_event_name: 'Notification', session_id: 's', message: 'hi' }),
      headers: { 'content-type': 'application/json', authorization: 'Bearer t' },
    });
    expect(res.status).toBe(200);
  });

  it('locks for a minute after five wrong codes', () => {
    let t = 0;
    const p = new Pairing('123456', () => t);
    for (let i = 0; i < 4; i++) expect(p.pair('x')).toEqual({ ok: false, reason: 'wrong' });
    expect(p.pair('x')).toMatchObject({ ok: false, reason: 'locked' });
    // Even the right code waits out the lock.
    expect(p.pair('123456')).toMatchObject({ ok: false, reason: 'locked' });
    t += 60_001;
    expect(p.pair('123456')).toMatchObject({ ok: true });
  });

  it('signs every device out when the code changes, and keeps them paired across restarts', () => {
    const secret = Buffer.alloc(32, 7);
    const cookie = (new Pairing('old-code', Date.now, secret).pair('old-code') as { cookie: string }).cookie.split(';')[0];
    expect(new Pairing('old-code', Date.now, secret).allows(cookie)).toBe(true);
    expect(new Pairing('new-code', Date.now, secret).allows(cookie)).toBe(false);
  });

  it('cannot be forged from a guessed code without the server secret', () => {
    const p = new Pairing('123456');
    // The old scheme (HMAC keyed by the code itself) must not work: guesses would bypass the lockout.
    const guess = createHmac('sha256', '123456').update('zzemal-panel-session-v1').digest('base64url');
    expect(p.allows(`${SESSION_COOKIE}=${guess}`)).toBe(false);
  });

  it('creates the session secret once with private permissions, then reuses it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'panel-secret-'));
    try {
      const path = join(dir, 'sub', 'session-secret');
      const a = loadSessionSecret(path);
      expect(a.length).toBe(32);
      expect(statSync(path).mode & 0o777).toBe(0o600);
      expect(loadSessionSecret(path).equals(a)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads cookies from a header', () => {
    expect(readCookie('a=1; panel_session=xyz; b=2', 'panel_session')).toBe('xyz');
    expect(readCookie(undefined, 'a')).toBeUndefined();
  });
});

describe('trackpad pairing', () => {
  let server: Server;
  afterEach(() => new Promise<void>((done) => server.close(() => done())));

  it('refuses the WebSocket without the pairing cookie', async () => {
    const pairing = new Pairing('123456');
    server = createServer((_, res) => res.end('ok'));
    attachTrackpad(server, new FakeInputReceiver(), { authorize: (req) => pairing.allows(req.headers.cookie) });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/api/trackpad`;
    const status = await new Promise<number>((resolve) => {
      const ws = new WebSocket(url);
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.on('error', () => resolve(-1));
    });
    expect(status).toBe(401);

    const cookie = (pairing.pair('123456') as { cookie: string }).cookie.split(';')[0];
    const opened = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(url, { headers: { cookie } });
      ws.on('open', () => {
        ws.close();
        resolve(true);
      });
      ws.on('error', () => resolve(false));
    });
    expect(opened).toBe(true);
  });
});
