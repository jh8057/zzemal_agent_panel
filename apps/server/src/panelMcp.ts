import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Approvals } from './approvals.js';
import type { CardBus } from './cards.js';
import type { EventStore } from './events.js';
import { registerStudyTools, type StudyToolDeps } from './studyMcp.js';
import { VERSION } from './version.js';

export type PanelMcpDeps = {
  events: EventStore;
  approvals: Approvals;
  cards: CardBus;
  /** How often to send progress while waiting, so clients that reset timeouts on progress keep waiting. */
  progressEveryMs?: number;
  /** 순공 timer tools (study_status, study_start, study_pause, study_stop, study_goal, study_report), AI sessions (session_start, session_end) and the AI work log (work_log). */
  study?: Pick<StudyToolDeps, 'study' | 'summary' | 'now'>;
};

const agentName = z.string().min(1).max(60).default('agent').describe('Who is asking, shown on the iPad');

/** The panel's own MCP server: agents use it to reach the iPad. */
export function createPanelMcpServer(deps: PanelMcpDeps): McpServer {
  const { events, approvals, cards } = deps;
  const progressEveryMs = deps.progressEveryMs ?? 10_000;
  const server = new McpServer({ name: 'zzemal-agent-panel', version: VERSION });

  server.registerTool(
    'show_card',
    {
      title: 'Show a card on the iPad',
      description: 'Shows a short card on the iPad panel (on top of whatever tab is open) and records it in the activity log.',
      inputSchema: {
        title: z.string().min(1).max(200),
        lines: z.array(z.string().max(500)).max(20).default([]),
        level: z.enum(['info', 'ok', 'warn', 'error']).default('info'),
        agent: agentName,
      },
    },
    async ({ title, lines, level, agent }) => {
      const card = cards.show({ agent, title, lines, level });
      events.add({ agent, tool: 'show_card', input: title, status: 'ok', result: lines.join(' / ') || title });
      return { content: [{ type: 'text', text: `Card ${card.id} shown on the iPad.` }] };
    },
  );

  server.registerTool(
    'request_approval',
    {
      title: 'Ask for approval on the iPad',
      description:
        'Shows an approval card on the iPad and waits until the person allows or rejects it. ' +
        'Anything other than an explicit allow (reject, timeout, cancel) means: do not go ahead.',
      inputSchema: {
        title: z.string().min(1).max(200).describe('What you want to do, in one line'),
        detail: z.string().max(1000).optional().describe('Extra detail, for example the command or file'),
        agent: agentName,
        timeout_seconds: z.number().int().min(5).max(3600).default(300),
      },
      outputSchema: { decision: z.enum(['allow', 'reject']), reason: z.enum(['ipad', 'timeout', 'cancelled']) },
    },
    async ({ title, detail, agent, timeout_seconds }, extra) => {
      const token = extra._meta?.progressToken;
      let progress = 0;
      const ticker =
        token === undefined
          ? undefined
          : setInterval(() => {
              progress += 1;
              void extra
                .sendNotification({
                  method: 'notifications/progress',
                  params: { progressToken: token, progress, message: 'iPad에서 승인을 기다리는 중' },
                })
                .catch(() => {});
            }, progressEveryMs);
      try {
        const outcome = await approvals.request(
          { agent, title, ...(detail ? { detail } : {}) },
          { timeoutMs: timeout_seconds * 1000, signal: extra.signal },
        );
        return {
          content: [{ type: 'text', text: outcome.decision === 'allow' ? 'allow' : `reject (${outcome.reason})` }],
          structuredContent: outcome,
        };
      } finally {
        if (ticker) clearInterval(ticker);
      }
    },
  );

  if (deps.study) registerStudyTools(server, { events, cards, ...deps.study });

  return server;
}
