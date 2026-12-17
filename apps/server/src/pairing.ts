import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const SESSION_COOKIE = 'panel_session';
/** Browsers cap cookie lifetimes at 400 days. */
const MAX_AGE_S = 400 * 24 * 60 * 60;
const MAX_WRONG = 5;
const LOCK_MS = 60_000;

export type PairResult = { ok: true; cookie: string } | { ok: false; reason: 'wrong' | 'locked'; retryInMs?: number };

/** Reads one cookie from a `Cookie` header. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Reads the server's session secret from `path`, creating a random one (mode 600) on first use.
 * It lives under data/ (git-ignored), so paired devices stay paired across restarts.
 */
export function loadSessionSecret(path: string): Buffer {
  if (existsSync(path)) {
    const saved = Buffer.from(readFileSync(path, 'utf8').trim(), 'base64url');
    if (saved.length >= 32) return saved;
  }
  const secret = randomBytes(32);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, secret.toString('base64url'), { mode: 0o600 });
  chmodSync(path, 0o600);
  return secret;
}

/**
 * One-time pairing for the iPad. The iPad sends `PANEL_PAIRING_CODE` once and gets a session cookie:
 * an HMAC of the code under a random server-side secret, so the cookie cannot be computed from a guessed code
 * (guessing only works through `/api/pair`, which locks), and changing the code signs every device out.
 * With no code, pairing is off.
 * Five wrong codes in a row lock pairing for a minute.
 */
export class Pairing {
  private readonly token?: string;
  private wrong = 0;
  private lockedUntil = 0;

  constructor(
    private readonly code: string | undefined,
    private readonly now: () => number = Date.now,
    secret: Buffer = randomBytes(32),
  ) {
    if (code) this.token = createHmac('sha256', secret).update(`zzemal-panel-session-v1\0${code}`).digest('base64url');
  }

  get enabled(): boolean {
    return this.token !== undefined;
  }

  /** True when pairing is off, or the `Cookie` header carries a valid session. */
  allows(cookieHeader: string | undefined): boolean {
    if (!this.token) return true;
    const value = readCookie(cookieHeader, SESSION_COOKIE);
    return value !== undefined && same(value, this.token);
  }

  pair(code: unknown): PairResult {
    if (!this.token || !this.code) return { ok: true, cookie: '' };
    const t = this.now();
    if (t < this.lockedUntil) return { ok: false, reason: 'locked', retryInMs: this.lockedUntil - t };
    if (typeof code !== 'string' || !same(code.trim(), this.code)) {
      this.wrong++;
      if (this.wrong >= MAX_WRONG) {
        this.wrong = 0;
        this.lockedUntil = t + LOCK_MS;
        return { ok: false, reason: 'locked', retryInMs: LOCK_MS };
      }
      return { ok: false, reason: 'wrong' };
    }
    this.wrong = 0;
    // HttpOnly: page scripts cannot read it. SameSite=Strict: other sites cannot make the iPad send it.
    // No Secure flag: the panel is plain HTTP on the home network.
    return { ok: true, cookie: `${SESSION_COOKIE}=${this.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${MAX_AGE_S}` };
  }
}
