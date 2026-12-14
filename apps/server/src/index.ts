import { serve } from '@hono/node-server';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { relative } from 'node:path';
import { createApp } from './app.js';
import { loadRootEnv } from './env.js';
import { loadPanelConfig } from './panel.js';

loadRootEnv(); // repo-root .env (git-ignored); shell variables still win

const port = Number(process.env.PORT ?? 8787);
// Built web app: apps/web/dist, relative to the process working directory as serveStatic expects.
const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));
const webRoot = existsSync(webDist) ? relative(process.cwd(), webDist) || '.' : undefined;

// Buttons for the Panel tab: panel.config.json at the repo root.
const panel = loadPanelConfig(fileURLToPath(new URL('../../../panel.config.json', import.meta.url)));

const app = createApp({ webRoot, panel });

serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`Panel server on http://localhost:${info.port}${webRoot ? '' : ' (API only: build apps/web to serve the UI)'}`);
});
