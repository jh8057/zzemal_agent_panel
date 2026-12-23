import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { createMacActionsServer, FakeMacExecutor, type MacExecutor } from './macActions.js';
import type { ServerConfig } from './panel.js';
import { VERSION } from './version.js';

export type ToolResult = { isError: boolean; lines: string[] };

export type HubOptions = {
  /** Timeout for connecting and listing tools, and for tool calls unless `callTimeoutMs` is set. */
  timeoutMs?: number;
  /** Timeout for tool calls (a Shortcut may run for up to a minute). */
  callTimeoutMs?: number;
  /** Environment to read `env` names from. */
  env?: NodeJS.ProcessEnv;
  /** Runs Mac actions. Defaults to the Phase 1 fake executor. */
  macExecutor?: MacExecutor;
  /** Extra built-in servers, for tests. */
  builtins?: Record<string, Builtin>;
};

/** Makes an in-process MCP server from its config. */
export type Builtin = (config: Extract<ServerConfig, { builtin: string }>) => McpServer;

type Connection = { client: Client; destructive: Set<string> };

/** Text content of an MCP tool result as display lines. Non-text content is summarised. */
export function resultLines(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((c: { type?: string; text?: string }) =>
    c?.type === 'text' && typeof c.text === 'string' ? c.text.split('\n') : [`(${c?.type ?? '알 수 없는'} 내용)`],
  );
}

/** Connects lazily to the MCP servers in config and calls their tools. */
export class McpHub {
  private connections = new Map<string, Promise<Connection>>();
  private builtins: Record<string, Builtin>;
  private timeoutMs: number;
  private callTimeoutMs: number;
  private env: NodeJS.ProcessEnv;

  constructor(private servers: Record<string, ServerConfig>, options: HubOptions = {}) {
    const macExecutor = options.macExecutor ?? new FakeMacExecutor();
    this.builtins = {
      'mac-actions': (config) => createMacActionsServer(config.targets ?? {}, macExecutor),
      ...options.builtins,
    };
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.callTimeoutMs = options.callTimeoutMs ?? this.timeoutMs;
    this.env = options.env ?? process.env;
  }

  /** True when the tool declares `destructiveHint` (checked after connecting). */
  async isDestructive(server: string, tool: string): Promise<boolean> {
    return (await this.connect(server)).destructive.has(tool);
  }

  async call(server: string, tool: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
    const config = this.servers[server];
    // Second line of defence: config parsing already rejects buttons outside the allow list.
    if (!config || !config.allow.includes(tool)) throw new Error(`허용되지 않은 툴이에요: ${server}/${tool}`);
    const { client } = await this.connect(server);
    const result = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: this.callTimeoutMs });
    return { isError: result.isError === true, lines: resultLines(result.content) };
  }

  async close() {
    const all = [...this.connections.values()];
    this.connections.clear();
    await Promise.allSettled(all.map(async (c) => (await c).client.close()));
  }

  private connect(server: string): Promise<Connection> {
    const cached = this.connections.get(server);
    if (cached) return cached;
    const conn: Promise<Connection> = this.open(server).then((c) => {
      // A server that exits later (or a dropped transport) is reopened on the next press.
      c.client.onclose = () => {
        if (this.connections.get(server) === conn) this.connections.delete(server);
      };
      return c;
    });
    // A failed connection is retried on the next press instead of being cached.
    conn.catch(() => {
      if (this.connections.get(server) === conn) this.connections.delete(server);
    });
    this.connections.set(server, conn);
    return conn;
  }

  private async open(server: string): Promise<Connection> {
    const config = this.servers[server];
    if (!config) throw new Error(`설정에 없는 MCP 서버예요: ${server}`);
    let transport: Transport;
    if ('builtin' in config) {
      const make = this.builtins[config.builtin];
      if (!make) throw new Error(`알 수 없는 내장 서버예요: ${config.builtin}`);
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await make(config).connect(serverSide);
      transport = clientSide;
    } else {
      const env: Record<string, string> = {};
      for (const key of ['PATH', 'HOME', ...(config.env ?? [])]) {
        const value = this.env[key];
        if (value !== undefined) env[key] = value;
      }
      transport = new StdioClientTransport({ command: config.command, args: config.args ?? [], env, stderr: 'inherit' });
    }
    const client = new Client({ name: 'zzemal-agent-panel', version: VERSION });
    try {
      await client.connect(transport, { timeout: this.timeoutMs });
      const { tools } = await client.listTools(undefined, { timeout: this.timeoutMs });
      const destructive = new Set(tools.filter((t) => t.annotations?.destructiveHint === true).map((t) => t.name));
      return { client, destructive };
    } catch (err) {
      // Do not leave a half-open client (or a stdio child process) behind.
      await client.close().catch(() => {});
      throw err;
    }
  }
}
