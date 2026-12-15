import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

/** Named things the Mac may open, from `panel.config.json`. Tools take these names, never raw URLs or paths. */
export type MacTargets = {
  urls?: Record<string, string>;
  apps?: Record<string, string>;
  shortcuts?: Record<string, string>;
};

export type MacAction = { kind: 'open_url' | 'open_app' | 'run_shortcut'; target: string; value: string };

/** Does the actual work on the Mac. Phase 1 only has the fake one; the real one (Phase 2) uses `open` and `shortcuts`. */
export interface MacExecutor {
  run(action: MacAction): Promise<string>;
}

/** Phase 1: records what would run and changes nothing. */
export class FakeMacExecutor implements MacExecutor {
  readonly history: MacAction[] = [];
  async run(action: MacAction): Promise<string> {
    this.history.push(action);
    const what = { open_url: '열었어요', open_app: '실행했어요', run_shortcut: '실행했어요' }[action.kind];
    return `${action.value} ${what} (가짜: Mac에서는 아무 일도 일어나지 않아요)`;
  }
}

const NAME = /^[A-Za-z0-9_-]+$/;

/** Validates the `targets` block of a mac-actions server. Throws with a readable message. */
export function parseMacTargets(raw: unknown, where: string): MacTargets {
  if (raw === undefined) return {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${where} must be an object`);
  const out: MacTargets = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key !== 'urls' && key !== 'apps' && key !== 'shortcuts') throw new Error(`${where}.${key}: only urls, apps and shortcuts`);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${where}.${key} must be an object of name: value`);
    const map: Record<string, string> = {};
    for (const [name, v] of Object.entries(value)) {
      if (!NAME.test(name)) throw new Error(`${where}.${key}.${name}: names are letters, digits, "_" or "-"`);
      if (typeof v !== 'string' || !v.trim()) throw new Error(`${where}.${key}.${name} must be a non-empty string`);
      if (key === 'urls' && !/^https?:\/\//.test(v)) throw new Error(`${where}.urls.${name} must start with http:// or https://`);
      if (key !== 'urls' && /[\n\r\0]/.test(v)) throw new Error(`${where}.${key}.${name} has control characters`);
      map[name] = v;
    }
    out[key] = map;
  }
  return out;
}

const TOOLS = [
  { tool: 'open_url', list: 'urls', title: 'Open a web page on the Mac' },
  { tool: 'open_app', list: 'apps', title: 'Open an app on the Mac' },
  { tool: 'run_shortcut', list: 'shortcuts', title: 'Run a macOS Shortcut' },
] as const;

/** MCP server with fixed Mac actions. Only names listed in `targets` can run. */
export function createMacActionsServer(targets: MacTargets, executor: MacExecutor): McpServer {
  const server = new McpServer({ name: 'mac-actions', version: '0.1.0' });
  for (const { tool, list, title } of TOOLS) {
    const names = Object.keys(targets[list] ?? {});
    server.registerTool(
      tool,
      {
        title,
        description: `${title}. Allowed names: ${names.length ? names.join(', ') : '(none configured)'}.`,
        inputSchema: { name: z.string().describe('One of the configured names') },
      },
      async ({ name }) => {
        const value = Object.hasOwn(targets[list] ?? {}, name) ? targets[list]![name] : undefined;
        if (value === undefined) {
          return { content: [{ type: 'text', text: `설정에 없는 이름이에요: ${name}` }], isError: true };
        }
        const text = await executor.run({ kind: tool, target: name, value });
        return { content: [{ type: 'text', text }] };
      },
    );
  }
  return server;
}
