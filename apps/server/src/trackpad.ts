import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';

/** Keys the iPad may send on their own (no free key codes). */
export const KEYS = ['enter', 'backspace', 'tab', 'escape', 'space', 'up', 'down', 'left', 'right'] as const;
/** Shortcuts the iPad may send. Kept to a fixed list on purpose. */
export const SHORTCUTS = ['cmd+c', 'cmd+v', 'cmd+x', 'cmd+z', 'cmd+shift+z', 'cmd+a', 'cmd+tab', 'cmd+w'] as const;

/** Media keys (play / pause, next, previous), as on the Mac keyboard. */
export const MEDIA_KEYS = ['play', 'next', 'previous'] as const;

export type Key = (typeof KEYS)[number];
export type MediaKey = (typeof MEDIA_KEYS)[number];
export type Shortcut = (typeof SHORTCUTS)[number];

/** One input from the iPad. Pointer deltas are in Mac points. */
export type InputEvent =
  | { t: 'move'; dx: number; dy: number }
  | { t: 'click'; button: 'left' | 'right' }
  | { t: 'scroll'; dx: number; dy: number }
  | { t: 'text'; text: string }
  | { t: 'key'; key: Key }
  | { t: 'shortcut'; combo: Shortcut }
  | { t: 'media'; key: MediaKey };

const MAX_DELTA = 400;
const MAX_TEXT = 200;

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number) => Math.max(-MAX_DELTA, Math.min(MAX_DELTA, Math.round(v)));

/** Validates one message from the iPad. Anything unexpected is rejected, never passed on. */
export function parseInput(raw: unknown): InputEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  switch (m.t) {
    case 'move':
    case 'scroll':
      return num(m.dx) && num(m.dy) ? { t: m.t, dx: clamp(m.dx as number), dy: clamp(m.dy as number) } : null;
    case 'click':
      return m.button === 'left' || m.button === 'right' ? { t: 'click', button: m.button } : null;
    case 'text': {
      if (typeof m.text !== 'string' || m.text.length === 0 || m.text.length > MAX_TEXT) return null;
      // Printable text only: control characters would act as keys.
      if (/[\u0000-\u001f\u007f]/.test(m.text)) return null;
      return { t: 'text', text: m.text };
    }
    case 'key':
      return (KEYS as readonly unknown[]).includes(m.key) ? { t: 'key', key: m.key as Key } : null;
    case 'shortcut':
      return (SHORTCUTS as readonly unknown[]).includes(m.combo) ? { t: 'shortcut', combo: m.combo as Shortcut } : null;
    case 'media':
      return (MEDIA_KEYS as readonly unknown[]).includes(m.key) ? { t: 'media', key: m.key as MediaKey } : null;
    default:
      return null;
  }
}

export type Pointer = { x: number; y: number; width: number; height: number };

/** Whether input reaches the Mac, and anything the iPad should say about it (shown on the Trackpad tab). */
export type ReceiverStatus = { real: boolean; note?: string };

/** Moves the Mac's pointer and types: `MacInputReceiver` on macOS, `FakeInputReceiver` in tests, demo and elsewhere. */
export interface InputReceiver {
  handle(e: InputEvent): void;
  pointer(): Pointer;
  status(): ReceiverStatus;
  /**
   * Receivers whose pointer or status changes later (a helper process) call `listener` on each change;
   * the socket then sends updates as they happen instead of a reply per input. Returns an unsubscribe function.
   */
  subscribe?(listener: () => void): () => void;
}

/** Keeps a virtual pointer on a virtual screen and remembers recent input. Touches nothing on the Mac. */
export class FakeInputReceiver implements InputReceiver {
  readonly log: InputEvent[] = [];
  private x: number;
  private y: number;

  constructor(private width = 1440, private height = 900, private keep = 200, private note = 'Mac 포인터는 움직이지 않고 미리보기만 움직여요') {
    this.x = Math.round(width / 2);
    this.y = Math.round(height / 2);
  }

  handle(e: InputEvent) {
    if (e.t === 'move') {
      this.x = Math.max(0, Math.min(this.width - 1, this.x + e.dx));
      this.y = Math.max(0, Math.min(this.height - 1, this.y + e.dy));
    }
    this.log.push(e);
    if (this.log.length > this.keep) this.log.splice(0, this.log.length - this.keep);
  }

  pointer(): Pointer {
    return { x: this.x, y: this.y, width: this.width, height: this.height };
  }

  status(): ReceiverStatus {
    return { real: false, note: this.note };
  }
}

export const TRACKPAD_PATH = '/api/trackpad';

/** A browser page from another site must not drive the Mac: only same-origin (or non-browser) clients. */
export function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/**
 * Adds the trackpad WebSocket to a Node HTTP server. The iPad opens it only while the Trackpad tab is open.
 * Every reply carries the pointer, so the tab can draw where it is.
 */
export function attachTrackpad(
  server: Server,
  receiver: InputReceiver,
  options: { path?: string; authorize?: (req: IncomingMessage) => boolean } = {},
): WebSocketServer {
  const path = options.path ?? TRACKPAD_PATH;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://local').pathname;
    } catch {
      // A request target URL() cannot parse would otherwise throw here and stop the whole server.
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    // Once an upgrade listener exists Node stops closing unknown upgrades, so answer them here.
    if (pathname !== path) {
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
      return;
    }
    if (!sameOrigin(req)) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    // Same pairing cookie as the other iPad routes.
    if (options.authorize && !options.authorize(req)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws: WebSocket) => {
    // Oversized or malformed frames emit 'error' on the socket; without a listener that would crash the server.
    ws.on('error', () => ws.terminate());
    const send = (msg: object) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
    const pointer = () => send({ t: 'pointer', ...receiver.pointer(), ...receiver.status() });
    pointer();
    const unsubscribe = receiver.subscribe?.(pointer);
    if (unsubscribe) ws.on('close', unsubscribe);
    ws.on('message', (data) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(data));
      } catch {
        parsed = null;
      }
      const input = parseInput(parsed);
      if (!input) {
        send({ t: 'error', error: 'bad_input' });
        return;
      }
      receiver.handle(input);
      if (!unsubscribe) pointer();
    });
  });

  return wss;
}
