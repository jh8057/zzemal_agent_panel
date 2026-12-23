import { serve } from '@hono/node-server';
import type { Server } from 'node:http';
import { attachTrackpad } from './trackpad.js';
import { chooseInputReceiver, MacInputReceiver } from './trackpadMac.js';
import { StudyStore } from './study.js';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { seedDemo, seedDemoRoutines } from './demo.js';
import { createApp } from './app.js';
import { loadRootEnv } from './env.js';
import { loadPanelConfig } from './panel.js';
import { McpHub } from './mcp.js';
import { EventStore } from './events.js';
import { loadSessionSecret, Pairing } from './pairing.js';
import { chooseMacExecutor, MAC_CALL_TIMEOUT_MS, RealMacExecutor } from './macActions.js';
import { startFakeEvents } from './fakeEvents.js';
import { RoutineStore } from './routines.js';
import { choosePromptPaster, PromptStore } from './prompts.js';
import { chooseMediaControl, MacMediaControl } from './media.js';

loadRootEnv(); // repo-root .env (git-ignored); shell variables still win

const port = Number(process.env.PORT ?? 8787);
// Built web app: apps/web/dist, relative to the process working directory as serveStatic expects.
const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));
const webRoot = existsSync(webDist) ? relative(process.cwd(), webDist) || '.' : undefined;

// Buttons for the Panel tab: panel.config.json at the repo root.
const panel = loadPanelConfig(fileURLToPath(new URL('../../../panel.config.json', import.meta.url)));

// `npm run demo`: a fresh database in a temp folder, filled with made-up data, fake activity always on.
const demo = process.argv.includes('--demo');

// Activity events in SQLite (data/ is git-ignored).
const dbPath = demo
  ? join(mkdtempSync(join(tmpdir(), 'panel-demo-')), 'panel.sqlite')
  : (process.env.PANEL_DB ?? fileURLToPath(new URL('../../../data/panel.sqlite', import.meta.url)));
const events = new EventStore(dbPath);
// Made-up agent activity only in demo mode; a normal run shows only real events (Claude Code hooks, panel MCP, buttons).
if (demo) startFakeEvents(events);


// Agents reach the panel's MCP server at /mcp; PANEL_MCP_TOKEN (in .env) protects it.
const mcpToken = process.env.PANEL_MCP_TOKEN || undefined;
if (!mcpToken) console.warn('PANEL_MCP_TOKEN is not set: /mcp accepts any caller on the network.');

// 순공 timer, in the same SQLite file.
const study = new StudyStore(dbPath);
if (demo) {
  seedDemo(events, study);
  console.log(`Demo mode: made-up data in ${dbPath}; nothing is written to data/.`);
}

// iPad pairing: with PANEL_PAIRING_CODE set, the iPad enters it once and every iPad route needs the session cookie.
// Demo mode has only made-up data and fake executors, so it skips pairing.
const pairingCode = demo ? undefined : process.env.PANEL_PAIRING_CODE?.trim() || undefined;
if (!pairingCode && !demo) console.warn('PANEL_PAIRING_CODE is not set: anyone on the network can use the panel and the trackpad.');
else if (pairingCode && (pairingCode === 'change-me' || pairingCode.length < 6)) console.warn('PANEL_PAIRING_CODE is the example value or very short: pick your own, 6 characters or more.');
// Session cookies are signed with a random secret kept in data/ (git-ignored), so paired devices survive restarts.
const pairing = new Pairing(
  pairingCode,
  Date.now,
  pairingCode ? loadSessionSecret(fileURLToPath(new URL('../../../data/session-secret', import.meta.url))) : undefined,
);

// Mac quick actions: real `open` / `shortcuts` on macOS once pairing is on, otherwise a fake that says why.
const macExecutor = chooseMacExecutor({ platform: process.platform, demo, paired: pairing.enabled, setting: process.env.MAC_EXECUTOR });
console.log(`Mac quick actions: ${macExecutor instanceof RealMacExecutor ? 'real (open, shortcuts)' : 'fake'}`);

// MCP servers for the buttons (connected on first use).
const mcp = new McpHub(panel.servers, { macExecutor, callTimeoutMs: MAC_CALL_TIMEOUT_MS });

// Trackpad tab: the iPad as mouse and keyboard. Real on macOS once pairing is on, otherwise a virtual pointer only.
const receiver = chooseInputReceiver({ platform: process.platform, demo, paired: pairing.enabled, setting: process.env.TRACKPAD });
console.log(`Trackpad: ${receiver instanceof MacInputReceiver ? 'real (Swift helper, needs Accessibility permission)' : 'fake'}`);

// Prompt library (same SQLite file). Pasting on the Mac uses the trackpad helper, so it is real exactly when the trackpad is.
const prompts = new PromptStore(dbPath);
const paster = choosePromptPaster(
  receiver,
  { platform: process.platform, demo, paired: pairing.enabled, setting: process.env.TRACKPAD },
  (r): r is MacInputReceiver => r instanceof MacInputReceiver,
);

// Volume and media keys: AppleScript for the volume, the trackpad helper for play / next / previous. Real exactly when the trackpad is.
const media = chooseMediaControl(
  receiver,
  { platform: process.platform, demo, paired: pairing.enabled, setting: process.env.TRACKPAD },
  (r): r is MacInputReceiver => r instanceof MacInputReceiver,
);
console.log(`Volume and media keys: ${media instanceof MacMediaControl ? 'real (osascript, trackpad helper)' : 'fake'}`);

// Weekly routines (same SQLite file).
const routines = new RoutineStore(dbPath);
if (demo) seedDemoRoutines(routines);

const app = createApp({ webRoot, panel, events, mcp, mcpToken, study, pairing, prompts, paster, routines, media });

// Close MCP connections (and stop stdio server processes) on shutdown.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    if (receiver instanceof MacInputReceiver) receiver.close();
    void mcp.close().finally(() => process.exit(0));
  });
}

const server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`Panel server on http://localhost:${info.port}${webRoot ? '' : ' (API only: build apps/web to serve the UI)'}`);
});

attachTrackpad(server as unknown as Server, receiver, { authorize: (req) => pairing.allows(req.headers.cookie) });
