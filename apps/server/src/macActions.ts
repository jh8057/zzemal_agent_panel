import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { execFile } from 'node:child_process';
import { z } from 'zod';
import { VERSION } from './version.js';

/** Named things the Mac may open, from `panel.config.json`. Tools take these names, never raw URLs or paths. */
export type MacTargets = {
  urls?: Record<string, string>;
  apps?: Record<string, string>;
  shortcuts?: Record<string, string>;
};

export type MacAction = { kind: 'open_url' | 'open_app' | 'run_shortcut'; target: string; value: string };

/** Does the actual work on the Mac: `RealMacExecutor` on macOS, `FakeMacExecutor` in tests, demo and elsewhere. */
export interface MacExecutor {
  run(action: MacAction): Promise<string>;
}

/** How long `open` and `shortcuts run` may take. */
export const OPEN_TIMEOUT_MS = 10_000;
export const SHORTCUT_TIMEOUT_MS = 60_000;
/** Tool-call timeout for the hub: longer than any action, so a slow Shortcut is reported by the executor, not cut off while it keeps running. */
export const MAC_CALL_TIMEOUT_MS = SHORTCUT_TIMEOUT_MS + 5_000;

const DONE = { open_url: '열었어요', open_app: '실행했어요', run_shortcut: '실행했어요' } as const;

/** Records what would run and changes nothing. `why` says on the card why nothing happened. */
export class FakeMacExecutor implements MacExecutor {
  readonly history: MacAction[] = [];
  constructor(private readonly why = 'Mac에서는 아무 일도 일어나지 않아요') {}
  async run(action: MacAction): Promise<string> {
    this.history.push(action);
    return `${action.value} ${DONE[action.kind]} (가짜: ${this.why})`;
  }
}

/** Runs a program with fixed arguments and no shell. Injectable for tests. */
export type RunFile = (file: string, args: string[], timeoutMs: number) => Promise<void>;

const runFile: RunFile = (file, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs, shell: false }, (err, _stdout, stderr) => {
      if (!err) return resolve();
      const detail = String(stderr || '').trim().split('\n')[0] || err.message;
      reject(new Error(detail));
    });
  });

/** The program and argv for one action. The value is always one argv entry, never parsed by a shell. */
export function macCommand(action: MacAction): { file: string; args: string[] } {
  switch (action.kind) {
    case 'open_url':
      return { file: '/usr/bin/open', args: [action.value] };
    case 'open_app':
      return { file: '/usr/bin/open', args: ['-a', action.value] };
    case 'run_shortcut':
      return { file: '/usr/bin/shortcuts', args: ['run', action.value] };
  }
}

/**
 * macOS: `open` for web pages and apps, `shortcuts run` for Shortcuts. Fixed programs, values from config only,
 * no shell. A Shortcut can take a while, so it gets a longer timeout.
 */
export class RealMacExecutor implements MacExecutor {
  constructor(private readonly run_: RunFile = runFile) {}
  async run(action: MacAction): Promise<string> {
    const { file, args } = macCommand(action);
    try {
      await this.run_(file, args, action.kind === 'run_shortcut' ? SHORTCUT_TIMEOUT_MS : OPEN_TIMEOUT_MS);
    } catch (err) {
      throw new Error(`${action.value}: ${err instanceof Error ? err.message : String(err)}`);
    }
    return `${action.value} ${DONE[action.kind]}`;
  }
}

/**
 * Picks the executor for this machine. Real only on macOS, outside demo mode, with pairing on
 * (so nobody else on the network can press buttons) and unless `MAC_EXECUTOR=fake`.
 */
export function chooseMacExecutor(opts: { platform: string; demo: boolean; paired: boolean; setting?: string }): MacExecutor {
  if (opts.demo) return new FakeMacExecutor('데모 모드');
  if (opts.setting === 'fake') return new FakeMacExecutor('MAC_EXECUTOR=fake');
  if (opts.platform !== 'darwin') return new FakeMacExecutor('Mac이 아닌 곳에서 실행 중');
  if (!opts.paired) return new FakeMacExecutor('PANEL_PAIRING_CODE를 설정해야 진짜로 실행돼요');
  return new RealMacExecutor();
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
      // A leading "-" would read as an option to `open` or `shortcuts`.
      if (key !== 'urls' && v.trim().startsWith('-')) throw new Error(`${where}.${key}.${name} must not start with "-"`);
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
  const server = new McpServer({ name: 'mac-actions', version: VERSION });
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
        try {
          const text = await executor.run({ kind: tool, target: name, value });
          return { content: [{ type: 'text', text }] };
        } catch (err) {
          return { content: [{ type: 'text', text: `실행하지 못했어요. ${err instanceof Error ? err.message : String(err)}` }], isError: true };
        }
      },
    );
  }
  return server;
}
