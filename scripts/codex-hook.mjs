#!/usr/bin/env node
// Codex hook → panel Activity tab.
//
// Codex runs command hooks only (no HTTP hooks), so each hook in ~/.codex/hooks.json runs this script.
// It reads the hook's JSON from stdin and POSTs it to the panel at /api/hooks/codex.
// It never answers with a decision: it prints nothing and always exits 0, so a panel that is
// off or slow never blocks or changes what Codex does.
//
// Token and port: PANEL_MCP_TOKEN and PORT from the environment, else from the repo's .env.
// PANEL_URL (for example http://127.0.0.1:8787) overrides the address.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TIMEOUT_MS = 2000;
const MAX_INPUT = 1024 * 1024;

/** KEY=value lines of a .env file. Missing file → {}. */
export function readEnvFile(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return {};
  }
  const out = {};
  for (const line of text.split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith('#')) continue;
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

/** Where to send and with which token. */
export function target(env, fileEnv) {
  const port = env.PORT ?? fileEnv.PORT ?? '8787';
  const base = (env.PANEL_URL ?? fileEnv.PANEL_URL ?? `http://127.0.0.1:${port}`).replace(/\/+$/, '');
  const token = env.PANEL_MCP_TOKEN ?? fileEnv.PANEL_MCP_TOKEN;
  return { url: `${base}/api/hooks/codex`, token };
}

async function readStdin() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_INPUT) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const body = await readStdin();
  if (!body?.trim()) return;
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { url, token } = target(process.env, readEnvFile(resolve(repo, '.env')));
  await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
    .catch(() => {})
    .finally(() => process.exit(0));
}
