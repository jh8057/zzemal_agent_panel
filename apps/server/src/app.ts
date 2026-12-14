import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { FAKE_TOOLS, newFakeState, type FakeTool, type ResultCard } from './fakeTools.js';
import type { PanelConfig } from './panel.js';

export type AppOptions = {
  /** Directory of the built web app. When set, the server also serves the iPad UI. */
  webRoot?: string;
  /** Clock, injectable for tests. */
  now?: () => Date;
  /** Panel buttons (from panel.config.json). */
  panel?: PanelConfig;
  /** Tools buttons may run. Defaults to the Phase 1 fake tools. */
  tools?: Record<string, FakeTool>;
};

export type ActionResult = { buttonId: string; tool: string; card: ResultCard; durationMs: number };

export const VERSION = '0.1.0';

export function createApp(options: AppOptions = {}) {
  const now = options.now ?? (() => new Date());
  const panel = options.panel ?? { buttons: [] };
  const tools = options.tools ?? FAKE_TOOLS;
  const state = newFakeState();
  const app = new Hono();

  app.get('/api/health', (c) =>
    c.json({ ok: true, version: VERSION, time: now().toISOString() }),
  );

  app.get('/api/panel', (c) => c.json(panel));

  app.post('/api/actions/:id', (c) => {
    const button = panel.buttons.find((b) => b.id === c.req.param('id'));
    if (!button) return c.json({ error: 'unknown_button' }, 404);
    const tool = Object.hasOwn(tools, button.tool) ? tools[button.tool] : undefined;
    const started = Date.now();
    let card: ResultCard;
    let status: 200 | 403 | 500 = 200;
    if (!tool) {
      status = 403;
      card = { title: button.label, status: 'error', lines: [`허용되지 않은 툴이에요: ${button.tool}`] };
    } else {
      try {
        card = tool({ now: now(), state });
      } catch (err) {
        status = 500;
        card = { title: button.label, status: 'error', lines: [err instanceof Error ? err.message : String(err)] };
      }
    }
    const result: ActionResult = { buttonId: button.id, tool: button.tool, card, durationMs: Date.now() - started };
    return c.json(result, status);
  });

  app.notFound((c) => {
    if (c.req.path.startsWith('/api/')) return c.json({ error: 'not_found' }, 404);
    return c.text('Not found', 404);
  });

  if (options.webRoot) {
    const root = options.webRoot;
    const files = serveStatic({ root });
    const spa = serveStatic({ root, path: 'index.html' });
    // API paths never fall through to the web app, so unknown API routes stay JSON 404s.
    app.use('*', async (c, next) => (c.req.path.startsWith('/api/') ? next() : files(c, next)));
    // Single-page app: unknown non-API paths fall back to index.html.
    app.get('*', async (c, next) => (c.req.path.startsWith('/api/') ? next() : spa(c, next)));
  }

  return app;
}
