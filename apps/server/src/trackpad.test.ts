import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { connect } from 'node:net';
import { WebSocket } from 'ws';
import { attachTrackpad, FakeInputReceiver, parseInput, TRACKPAD_PATH } from './trackpad.js';

describe('parseInput', () => {
  it('accepts the known messages and clamps deltas', () => {
    expect(parseInput({ t: 'move', dx: 3.6, dy: -2 })).toEqual({ t: 'move', dx: 4, dy: -2 });
    expect(parseInput({ t: 'move', dx: 9999, dy: -9999 })).toEqual({ t: 'move', dx: 400, dy: -400 });
    expect(parseInput({ t: 'scroll', dx: 0, dy: 12 })).toEqual({ t: 'scroll', dx: 0, dy: 12 });
    expect(parseInput({ t: 'click', button: 'right' })).toEqual({ t: 'click', button: 'right' });
    expect(parseInput({ t: 'text', text: '안녕 hello' })).toEqual({ t: 'text', text: '안녕 hello' });
    expect(parseInput({ t: 'key', key: 'enter' })).toEqual({ t: 'key', key: 'enter' });
    expect(parseInput({ t: 'shortcut', combo: 'cmd+c' })).toEqual({ t: 'shortcut', combo: 'cmd+c' });
  });

  it('rejects anything else', () => {
    for (const bad of [
      null,
      'move',
      { t: 'move', dx: 'a', dy: 1 },
      { t: 'move', dx: Infinity, dy: 1 },
      { t: 'click', button: 'middle' },
      { t: 'text', text: '' },
      { t: 'text', text: 'x'.repeat(201) },
      { t: 'text', text: 'rm -rf /\n' },
      { t: 'key', key: 'f12' },
      { t: 'shortcut', combo: 'cmd+q' },
      { t: 'shortcut', combo: 'cmd+space' },
      { t: 'shell', cmd: 'ls' },
    ]) {
      expect(parseInput(bad)).toBeNull();
    }
  });
});

describe('FakeInputReceiver', () => {
  it('moves a virtual pointer within the screen and keeps a short log', () => {
    const r = new FakeInputReceiver(100, 50, 3);
    expect(r.pointer()).toEqual({ x: 50, y: 25, width: 100, height: 50 });
    r.handle({ t: 'move', dx: 400, dy: -400 });
    expect(r.pointer()).toMatchObject({ x: 99, y: 0 });
    r.handle({ t: 'click', button: 'left' });
    r.handle({ t: 'text', text: 'a' });
    r.handle({ t: 'key', key: 'enter' });
    expect(r.log.map((e) => e.t)).toEqual(['click', 'text', 'key']);
  });
});

describe('trackpad WebSocket', () => {
  let server: Server;
  afterEach(() => new Promise<void>((done) => server.close(() => done())));

  const start = async (receiver: FakeInputReceiver) => {
    server = createServer((_, res) => res.end('ok'));
    attachTrackpad(server, receiver);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    return `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };

  /** Opens a socket and collects replies. */
  const open = (url: string, origin?: string) =>
    new Promise<{ ws: WebSocket; replies: unknown[]; next: () => Promise<unknown> }>((resolve, reject) => {
      const ws = new WebSocket(url, origin ? { origin } : {});
      const replies: unknown[] = [];
      const waiters: ((m: unknown) => void)[] = [];
      ws.on('message', (d) => {
        const m = JSON.parse(String(d));
        const w = waiters.shift();
        if (w) w(m);
        else replies.push(m);
      });
      const next = () => (replies.length ? Promise.resolve(replies.shift()) : new Promise((r) => waiters.push(r)));
      ws.on('open', () => resolve({ ws, replies, next }));
      ws.on('error', reject);
    });

  it('applies input and answers with the pointer', async () => {
    const receiver = new FakeInputReceiver(1440, 900);
    const base = await start(receiver);
    const { ws, next } = await open(`${base}${TRACKPAD_PATH}`);
    expect(await next()).toMatchObject({ t: 'pointer', x: 720, y: 450, width: 1440, height: 900, real: false });
    ws.send(JSON.stringify({ t: 'move', dx: 10, dy: -5 }));
    expect(await next()).toMatchObject({ t: 'pointer', x: 730, y: 445 });
    ws.send(JSON.stringify({ t: 'shortcut', combo: 'cmd+q' }));
    expect(await next()).toEqual({ t: 'error', error: 'bad_input' });
    ws.send('not json');
    expect(await next()).toEqual({ t: 'error', error: 'bad_input' });
    expect(receiver.log).toEqual([{ t: 'move', dx: 10, dy: -5 }]);
    ws.close();
  });

  it('refuses pages from other sites and other paths', async () => {
    const base = await start(new FakeInputReceiver());
    await expect(open(`${base}${TRACKPAD_PATH}`, 'http://evil.example')).rejects.toThrow(/403/);
    const port = new URL(base).port;
    const same = await open(`${base}${TRACKPAD_PATH}`, `http://127.0.0.1:${port}`);
    same.ws.close();
    await expect(open(`${base}/api/other`)).rejects.toThrow(/404/);
  });

  it('survives an unparsable request target and an oversized frame', async () => {
    const base = await start(new FakeInputReceiver());
    const port = Number(new URL(base).port);
    const reply = await new Promise<string>((resolve) => {
      const sock = connect(port, '127.0.0.1', () =>
        sock.write('GET //[ HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n'),
      );
      let data = '';
      sock.on('data', (d) => (data += d));
      sock.on('close', () => resolve(data));
    });
    expect(reply).toMatch(/400/);

    const big = await open(`${base}${TRACKPAD_PATH}`);
    await big.next();
    const closed = new Promise<number>((r) => big.ws.on('close', (code) => r(code)));
    big.ws.send('x'.repeat(10_000));
    expect(await closed).not.toBe(1000);

    // Still serving.
    const again = await open(`${base}${TRACKPAD_PATH}`);
    expect(await again.next()).toMatchObject({ t: 'pointer' });
    again.ws.close();
  });
});

describe('trackpad WebSocket with a receiver that updates later', () => {
  it('pushes updates when the receiver reports them', async () => {
    let notify = () => {};
    let x = 0;
    const receiver = {
      handle: () => {},
      pointer: () => ({ x, y: 0, width: 10, height: 10 }),
      status: () => ({ real: true }),
      subscribe: (l: () => void) => {
        notify = l;
        return () => {};
      },
    };
    const server = createServer();
    attachTrackpad(server, receiver);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}${TRACKPAD_PATH}`);
    const msgs: { x: number }[] = [];
    ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
    await new Promise((r) => ws.on('open', r));
    await new Promise((r) => setTimeout(r, 50));
    ws.send(JSON.stringify({ t: 'move', dx: 1, dy: 1 }));
    await new Promise((r) => setTimeout(r, 50));
    expect(msgs).toHaveLength(1); // no stale reply per input
    x = 7;
    notify();
    await new Promise((r) => setTimeout(r, 50));
    expect(msgs.at(-1)).toMatchObject({ x: 7 });
    ws.close();
    await new Promise<void>((r) => server.close(() => r()));
  });
});
