import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';

export type AppOptions = {
  /** Directory of the built web app. When set, the server also serves the iPad UI. */
  webRoot?: string;
  /** Clock, injectable for tests. */
  now?: () => Date;
};

export const VERSION = '0.1.0';

export function createApp(options: AppOptions = {}) {
  const now = options.now ?? (() => new Date());
  const app = new Hono();

  app.get('/api/health', (c) =>
    c.json({ ok: true, version: VERSION, time: now().toISOString() }),
  );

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
