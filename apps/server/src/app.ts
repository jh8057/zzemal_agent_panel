import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { streamSSE } from 'hono/streaming';
import { EventStore } from './events.js';
import { aiWindowStart, MAX_TAG_LENGTH, MAX_TAGS, StudyStore } from './study.js';
import { studyHistory } from './studyHistory.js';
import { parseRange, workLog } from './workLog.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { McpHub } from './mcp.js';
import { Approvals } from './approvals.js';
import { CardBus } from './cards.js';
import { createPanelMcpServer } from './panelMcp.js';
import { ClaudeHooks, type HookInput } from './claudeHooks.js';
import { isRiskyInConfig, splitTool, type PanelConfig } from './panel.js';
import { Pairing } from './pairing.js';
import { MAX_ROUTINES, parseRoutineInput, RoutineStore } from './routines.js';
import { FakePromptPaster, parsePromptInput, PromptStore, type PromptPaster } from './prompts.js';
import { VERSION } from './version.js';
import { FakeMediaControl, isMediaKey, parseVolume, type MediaControl } from './media.js';

/** Result card shown on the iPad after a button runs. */
export type ResultCard = { title: string; status: 'ok' | 'error'; lines: string[] };

export type AppOptions = {
  /** Directory of the built web app. When set, the server also serves the iPad UI. */
  webRoot?: string;
  /** Clock, injectable for tests. */
  now?: () => Date;
  /** Panel buttons (from panel.config.json). */
  panel?: PanelConfig;
  /** MCP connections for button tools. Defaults to a hub over `panel.servers`. */
  mcp?: McpHub;
  /** Activity events. Defaults to an in-memory store. */
  events?: EventStore;
  /** 순공 timer. Defaults to an in-memory store. */
  study?: StudyStore;
  /** Cards for the iPad (show_card, study changes). Defaults to a new bus. */
  cards?: CardBus;
  /** SSE keep-alive interval. */
  pingMs?: number;
  /** When set, `/mcp` and `/api/hooks/claude` require `Authorization: Bearer <token>`. */
  mcpToken?: string;
  /** How often stale Claude steps are closed; 0 turns the timer off. */
  sweepMs?: number;
  /** iPad pairing. Defaults to off (every iPad route open). */
  pairing?: Pairing;
  /** Prompt library. Defaults to an in-memory store with the starter prompts. */
  prompts?: PromptStore;
  /** Weekly routines. Defaults to an in-memory store with the starter routines. */
  routines?: RoutineStore;
  /** Puts a prompt into the Mac's focused input box. Defaults to a fake that touches nothing. */
  paster?: PromptPaster;
  /** Mac volume and media keys. Defaults to a fake that keeps the volume in memory. */
  media?: MediaControl;
};

/** iPad routes that work before pairing. Hooks have their own bearer token. */
const OPEN_ROUTES = new Set(['/api/health', '/api/pair', '/api/hooks/claude', '/api/hooks/codex']);

export type ActionResult = { buttonId: string; tool: string; card: ResultCard; durationMs: number };

export function createApp(options: AppOptions = {}) {
  const now = options.now ?? (() => new Date());
  const panel = options.panel ?? { servers: {}, buttons: [] };
  const mcp = options.mcp ?? new McpHub(panel.servers);
  const events = options.events ?? new EventStore(':memory:', now);
  const study = options.study ?? new StudyStore(':memory:', now);
  const pingMs = options.pingMs ?? 25_000;
  const approvals = new Approvals(events, now);
  const cards = options.cards ?? new CardBus(now);
  const claudeHooks = new ClaudeHooks(events);
  const codexHooks = new ClaudeHooks(events, undefined, undefined, 'codex');
  // Close steps whose result never came, even while no hooks arrive.
  if (options.sweepMs !== 0) {
    setInterval(() => {
      claudeHooks.sweep();
      codexHooks.sweep();
    }, options.sweepMs ?? 60_000).unref?.();
  }
  const authorized = (header: string | undefined) => !options.mcpToken || header === `Bearer ${options.mcpToken}`;
  const pairing = options.pairing ?? new Pairing(undefined);
  const prompts = options.prompts ?? new PromptStore(':memory:', now);
  const routines = options.routines ?? new RoutineStore(':memory:', now);
  const paster = options.paster ?? new FakePromptPaster();
  const media = options.media ?? new FakeMediaControl();
  const app = new Hono();

  // Every iPad route needs the pairing cookie once a pairing code is set.
  app.use('/api/*', async (c, next) => {
    if (OPEN_ROUTES.has(c.req.path) || pairing.allows(c.req.header('cookie'))) return next();
    return c.json({ error: 'not_paired' }, 401);
  });

  app.get('/api/health', (c) => {
    const state = !pairing.enabled ? 'off' : pairing.allows(c.req.header('cookie')) ? 'paired' : 'needed';
    return c.json({ ok: true, version: VERSION, time: now().toISOString(), pairing: state });
  });

  // The iPad sends the pairing code once and gets a session cookie.
  app.post('/api/pair', async (c) => {
    const { code } = (await c.req.json().catch(() => ({}))) as { code?: unknown };
    const result = pairing.pair(code);
    if (!result.ok) {
      return result.reason === 'locked'
        ? c.json({ error: 'locked', retryInMs: result.retryInMs }, 429)
        : c.json({ error: 'wrong_code' }, 403);
    }
    if (result.cookie) c.header('set-cookie', result.cookie);
    return c.json({ ok: true });
  });

  // 순공 timer and today's AI session time (from activity events around today; aiTime clips to today).
  const studySummary = () => study.summary(events.since(aiWindowStart(now())));
  app.get('/api/study', (c) => c.json(studySummary()));
  // Per-day 순공 and AI time for the history tab: ?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive, at most 62 days).
  app.get('/api/study/history', (c) => {
    const range = parseRange(c.req.query('from'), c.req.query('to'));
    if ('error' in range) return c.json(range, 400);
    return c.json(studyHistory(study, events, range.from, range.to, now()));
  });
  // AI work log for a range as Markdown (same range rules as history), for a portfolio or a retro.
  app.get('/api/study/worklog', (c) => {
    const range = parseRange(c.req.query('from'), c.req.query('to'));
    if ('error' in range) return c.json(range, 400);
    return c.json(workLog(study, events, range.from, range.to, now()));
  });
  // Daily 순공 goal: { minutes: 10..960 } sets it, { minutes: null } clears it. Answers with the new summary.
  app.put('/api/study/goal', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { minutes?: unknown } | null;
    const minutes = body?.minutes;
    if (minutes !== null && typeof minutes !== 'number') return c.json({ error: 'bad_goal' }, 400);
    if (!study.setGoal(minutes)) return c.json({ error: 'bad_goal' }, 400);
    return c.json(studySummary());
  });
  // Break nudge: { minutes: 15..180 } after that much study without a pause, { minutes: 0 } turns it off.
  app.put('/api/study/break', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { minutes?: unknown } | null;
    if (typeof body?.minutes !== 'number' || !study.setBreakAfter(body.minutes)) return c.json({ error: 'bad_break' }, 400);
    return c.json(studySummary());
  });
  // Activity tag for the timer: { tag: "개발" } picks one (from now on, when running), { tag: null } picks none.
  app.put('/api/study/tag', async (c) => {
    const tag = ((await c.req.json().catch(() => null)) as { tag?: unknown } | null)?.tag;
    if (tag !== null && typeof tag !== 'string') return c.json({ error: 'bad_tag' }, 400);
    if (!study.setTag(tag)) return c.json({ error: 'unknown_tag', message: '목록에 없는 태그예요' }, 404);
    return c.json(studySummary());
  });
  // The tag list: POST { name } adds one, DELETE { name } takes one off (recorded time keeps its tag).
  app.post('/api/study/tags', async (c) => {
    const name = ((await c.req.json().catch(() => null)) as { name?: unknown } | null)?.name;
    const result = typeof name === 'string' ? study.addTag(name) : 'bad_tag';
    if (result === 'ok') return c.json(studySummary());
    const message = {
      bad_tag: `태그는 1~${MAX_TAG_LENGTH}자로 적어 주세요`,
      exists: '이미 있는 태그예요',
      too_many: `태그는 ${MAX_TAGS}개까지예요`,
    }[result];
    return c.json({ error: result, message }, 400);
  });
  app.delete('/api/study/tags', async (c) => {
    const name = ((await c.req.json().catch(() => null)) as { name?: unknown } | null)?.name;
    if (typeof name !== 'string' || !study.removeTag(name)) return c.json({ error: 'unknown_tag', message: '목록에 없는 태그예요' }, 404);
    return c.json(studySummary());
  });
  app.post('/api/study/:action', (c) => {
    const action = c.req.param('action');
    if (action === 'start') study.start();
    else if (action === 'pause') study.pause();
    else if (action === 'stop') study.stop();
    else return c.json({ error: 'unknown_action' }, 404);
    return c.json(studySummary());
  });

  // Buttons for the iPad, without server details. `risky` buttons ask for confirmation first.
  app.get('/api/panel', (c) =>
    c.json({
      buttons: panel.buttons.map(({ id, label, icon, tool }) => ({
        id,
        label,
        ...(icon !== undefined ? { icon } : {}),
        tool,
        risky: isRiskyInConfig(panel, tool),
      })),
    }),
  );

  app.post('/api/actions/:id', async (c) => {
    const button = panel.buttons.find((b) => b.id === c.req.param('id'));
    if (!button) return c.json({ error: 'unknown_button' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { confirm?: unknown };
    const { server, name } = splitTool(button.tool);
    const fail = (lines: string[]): ResultCard => ({ title: button.label, status: 'error', lines });

    // Risky tools (marked in config, or declaring destructiveHint) run only after the iPad confirms.
    if (body.confirm !== true) {
      let risky = isRiskyInConfig(panel, button.tool);
      if (!risky) {
        try {
          risky = await mcp.isDestructive(server, name);
        } catch (err) {
          // Fail closed: if we cannot tell whether the tool is destructive, do not run it.
          const lines = ['안전 확인을 못 해서 실행하지 않았어요.', err instanceof Error ? err.message : String(err)];
          const result: ActionResult = { buttonId: button.id, tool: button.tool, card: fail(lines), durationMs: 0 };
          return c.json(result, 502);
        }
      }
      if (risky) {
        return c.json({ needsConfirm: true, buttonId: button.id, message: `${button.label}: 정말 실행할까요?` }, 409);
      }
    }

    const started = Date.now();
    const logged = events.add({ agent: 'panel', tool: button.tool, input: button.label });
    let card: ResultCard;
    let status: 200 | 502 = 200;
    try {
      const result = await mcp.call(server, name, button.args);
      card = { title: button.label, status: result.isError ? 'error' : 'ok', lines: result.lines };
      if (result.isError) status = 502;
    } catch (err) {
      status = 502;
      card = fail([err instanceof Error ? err.message : String(err)]);
    }
    const result: ActionResult = { buttonId: button.id, tool: button.tool, card, durationMs: Date.now() - started };
    events.update(
      logged.id,
      card.status === 'ok'
        ? { status: 'ok', result: card.lines.join(' / '), durationMs: result.durationMs }
        : { status: 'error', error: card.lines.join(' / '), durationMs: result.durationMs },
    );
    return c.json(result, status);
  });

  // Prompt library: saved prompts the iPad pastes into the AI's input box on the Mac.
  const rowId = (raw: string) => (/^\d+$/.test(raw) ? Number(raw) : NaN);
  app.get('/api/prompts', (c) => c.json({ prompts: prompts.list() }));
  app.post('/api/prompts', async (c) => {
    const input = parsePromptInput(await c.req.json().catch(() => null));
    if (!input.ok) return c.json({ error: 'bad_prompt', message: input.error }, 400);
    return c.json({ prompt: prompts.add(input) }, 201);
  });
  app.put('/api/prompts/:id', async (c) => {
    const input = parsePromptInput(await c.req.json().catch(() => null));
    if (!input.ok) return c.json({ error: 'bad_prompt', message: input.error }, 400);
    const prompt = prompts.update(rowId(c.req.param('id')), input);
    return prompt ? c.json({ prompt }) : c.json({ error: 'not_found' }, 404);
  });
  app.delete('/api/prompts/:id', (c) =>
    prompts.remove(rowId(c.req.param('id'))) ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404),
  );
  // Pastes a saved prompt on the Mac (clipboard + ⌘V), with Enter when `submit` is true. Only stored prompts:
  // the iPad names one by id and never sends text of its own here.
  app.post('/api/prompts/:id/paste', async (c) => {
    const prompt = prompts.get(rowId(c.req.param('id')));
    if (!prompt) return c.json({ error: 'not_found' }, 404);
    const { submit } = (await c.req.json().catch(() => ({}))) as { submit?: unknown };
    const started = Date.now();
    const logged = events.add({ agent: 'panel', tool: 'prompt.paste', input: `프롬프트: ${prompt.title}${submit === true ? ' (보내기)' : ''}` });
    try {
      const result = await paster.paste(prompt.body, submit === true);
      const updated = result.real ? prompts.used(prompt.id)! : prompt;
      events.update(logged.id, { status: result.note ? 'warn' : 'ok', result: result.note ?? 'Mac에 붙여넣음', durationMs: Date.now() - started });
      return c.json({ prompt: updated, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      events.update(logged.id, { status: 'error', error: message, durationMs: Date.now() - started });
      return c.json({ error: 'paste_failed', message }, 502);
    }
  });

  // Mac volume and media keys. Only a whole number 0 to 100 or one of the fixed keys reaches the Mac.
  const mediaFailed = (c: { json: (body: unknown, status: 502) => Response }, err: unknown) =>
    c.json({ error: 'media_failed', message: err instanceof Error ? err.message : String(err) }, 502);
  app.get('/api/media', async (c) => {
    try {
      return c.json(await media.state());
    } catch (err) {
      return mediaFailed(c, err);
    }
  });
  app.put('/api/media/volume', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { level?: unknown } | null;
    const level = parseVolume(body?.level);
    if (level === null) return c.json({ error: 'bad_volume', message: '음량은 0에서 100 사이의 정수예요' }, 400);
    try {
      return c.json(await media.setVolume(level));
    } catch (err) {
      return mediaFailed(c, err);
    }
  });
  app.post('/api/media/:key', async (c) => {
    const key = c.req.param('key');
    if (!isMediaKey(key)) return c.json({ error: 'unknown_key' }, 400);
    try {
      return c.json(await media.press(key));
    } catch (err) {
      return mediaFailed(c, err);
    }
  });

  // Weekly routines (홈트, 책 읽기…). Every change answers with the whole list, so the iPad shows what is stored.
  app.get('/api/routines', (c) => c.json(routines.list()));
  app.post('/api/routines', async (c) => {
    const input = parseRoutineInput(await c.req.json().catch(() => null));
    if (!input.ok) return c.json({ error: 'bad_routine', message: input.error }, 400);
    if (!routines.add(input)) return c.json({ error: 'too_many', message: `루틴은 ${MAX_ROUTINES}개까지예요` }, 400);
    return c.json(routines.list(), 201);
  });
  app.put('/api/routines/:id', async (c) => {
    const input = parseRoutineInput(await c.req.json().catch(() => null));
    if (!input.ok) return c.json({ error: 'bad_routine', message: input.error }, 400);
    return routines.update(rowId(c.req.param('id')), input) ? c.json(routines.list()) : c.json({ error: 'not_found' }, 404);
  });
  app.delete('/api/routines/:id', (c) =>
    routines.remove(rowId(c.req.param('id'))) ? c.json(routines.list()) : c.json({ error: 'not_found' }, 404),
  );
  // Marks one day done or not: { done: true | false }. Only the last 7 days, so a forgotten check can be filled in.
  app.put('/api/routines/:id/days/:date', async (c) => {
    const { done } = ((await c.req.json().catch(() => null)) ?? {}) as { done?: unknown };
    if (typeof done !== 'boolean') return c.json({ error: 'bad_check' }, 400);
    const result = routines.check(rowId(c.req.param('id')), c.req.param('date'), done);
    if (result === 'not_found') return c.json({ error: result }, 404);
    if (result === 'bad_date') return c.json({ error: result, message: '최근 7일만 체크할 수 있어요' }, 400);
    return c.json(routines.list());
  });

  // Allow / reject from the iPad for anything waiting for approval.
  app.post('/api/approvals/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const { decision } = (await c.req.json().catch(() => ({}))) as { decision?: unknown };
    if (decision !== 'allow' && decision !== 'reject') return c.json({ error: 'bad_decision' }, 400);
    const event = Number.isInteger(id) ? approvals.decide(id, decision) : undefined;
    if (!event) return c.json({ error: 'not_waiting' }, 404);
    return c.json({ event });
  });

  // The panel's own MCP server (Streamable HTTP, stateless): agents call show_card and request_approval here.
  app.all('/mcp', async (c) => {
    if (!authorized(c.req.header('authorization'))) return c.json({ error: 'unauthorized' }, 401);
    const server = createPanelMcpServer({ events, approvals, cards, study: { study, summary: studySummary, now } });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    const res = await transport.handleRequest(c.req.raw);
    // Stateless: drop this server once the response (which may stream while waiting for approval) is done.
    c.req.raw.signal.addEventListener('abort', () => void server.close(), { once: true });
    return res;
  });

  // Claude Code HTTP hooks (UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, Notification, Stop,
  // SessionEnd): each session's requests, steps and answers on the Activity tab. An empty 200 tells Claude Code "no decision", so the panel only watches and never blocks a tool.
  // Codex hooks (UserPromptSubmit, PreToolUse, PostToolUse, PermissionRequest, Stop, SessionEnd) come the same way
  // through scripts/codex-hook.mjs, since Codex runs command hooks only.
  for (const [path, hooks] of [['/api/hooks/claude', claudeHooks], ['/api/hooks/codex', codexHooks]] as const) {
    app.post(path, async (c) => {
      if (!authorized(c.req.header('authorization'))) return c.json({ error: 'unauthorized' }, 401);
      const body = (await c.req.json().catch(() => undefined)) as HookInput | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) return c.json({ error: 'bad_json' }, 400);
      await hooks.handle(body);
      return c.body(null, 200);
    });
  }

  app.get('/api/events', (c) => c.json({ events: events.list(Number(c.req.query('limit') ?? 50)) }));

  // Live activity: one `snapshot` (50 newest plus every open call, newest first), then an `event` each time a row is added or changes.
  app.get('/api/events/stream', (c) =>
    streamSSE(c, async (stream) => {
      const send = (event: string, data: unknown, id?: string) =>
        stream.writeSSE({ event, data: JSON.stringify(data), id }).catch(() => {});
      // Read the snapshot and subscribe in the same tick so no event falls between them;
      // writes are queued in order, so live events always follow the snapshot.
      const snapshot = events.snapshot(50);
      const unsubscribe = events.subscribe((e) => void send('event', e, String(e.id)));
      const unsubscribeCards = cards.subscribe((card) => void send('card', card));
      void send('snapshot', snapshot);
      const ping = setInterval(() => void send('ping', {}), pingMs);
      await new Promise<void>((resolve) => {
        if (stream.aborted) resolve();
        else stream.onAbort(resolve);
      });
      clearInterval(ping);
      unsubscribe();
      unsubscribeCards();
    }),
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
