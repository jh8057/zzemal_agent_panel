import { spawn } from 'node:child_process';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(import.meta.dirname, '../../../scripts/codex-hook.mjs');

/** Runs the hook script with `stdin`, returns its exit code and output. */
function run(stdin: string, env: Record<string, string>) {
  return new Promise<{ code: number | null; out: string }>((done) => {
    const child = spawn(process.execPath, [SCRIPT], { env: { PATH: process.env.PATH ?? '', ...env } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => done({ code, out }));
    child.stdin.end(stdin);
  });
}

let close: (() => void) | undefined;
afterEach(() => close?.());

describe('scripts/codex-hook.mjs', () => {
  it('forwards the hook JSON to /api/hooks/codex with the token, printing nothing', async () => {
    const got: { url?: string; auth?: string; body: string }[] = [];
    const server = createServer((req: IncomingMessage, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        got.push({ url: req.url, auth: req.headers.authorization, body });
        res.end();
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    close = () => server.close();
    const port = (server.address() as AddressInfo).port;
    const input = JSON.stringify({ hook_event_name: 'Stop', session_id: 's', last_assistant_message: '끝' });
    const r = await run(input, { PANEL_URL: `http://127.0.0.1:${port}`, PANEL_MCP_TOKEN: 'tok' });
    expect(r).toEqual({ code: 0, out: '' });
    expect(got).toEqual([{ url: '/api/hooks/codex', auth: 'Bearer tok', body: input }]);
  });

  it('exits 0 quietly when the panel is not running', async () => {
    const r = await run('{"hook_event_name":"Stop"}', { PANEL_URL: 'http://127.0.0.1:9', PANEL_MCP_TOKEN: 'tok' });
    expect(r).toEqual({ code: 0, out: '' });
  });
});
