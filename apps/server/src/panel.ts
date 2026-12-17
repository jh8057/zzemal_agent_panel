import { readFileSync } from 'node:fs';
import { parseMacTargets, type MacTargets } from './macActions.js';

/** One button on the Panel tab. It runs exactly one MCP tool with fixed arguments. */
export type PanelButton = {
  id: string;
  label: string;
  /** `server/tool`, for example `mac/open_app`. */
  tool: string;
  /** Fixed arguments for the tool. The iPad never sends arguments of its own. */
  args?: Record<string, unknown>;
  icon?: string;
};

/** How to reach an MCP server. */
export type ServerConfig = (
  /** In-process server: "mac-actions" (with `targets`). Tests can register others. */
  | { builtin: string; targets?: MacTargets }
  | {
      command: string;
      args?: string[];
      /** Names of environment variables (from `.env` or the shell) passed to the server. Values never live in config. */
      env?: string[];
    }
) & {
  /** Tools on this server that buttons may use. Anything else is refused. */
  allow: string[];
  /** Tools that need a confirm step on the iPad before they run. */
  risky?: string[];
};

export type PanelConfig = { servers: Record<string, ServerConfig>; buttons: PanelButton[] };

const ID = /^[a-z0-9][a-z0-9-]*$/;
const NAME = /^[A-Za-z0-9_.-]+$/;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isNameList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string' && NAME.test(x));

export function splitTool(tool: string): { server: string; name: string } {
  const i = tool.indexOf('/');
  return { server: tool.slice(0, i), name: tool.slice(i + 1) };
}

function parseServer(name: string, raw: unknown, builtins: readonly string[]): ServerConfig {
  const where = `panel config: servers.${name}`;
  if (!NAME.test(name)) throw new Error(`${where}: name must be letters, digits, "_", "-" or "."`);
  if (!isObject(raw)) throw new Error(`${where} must be an object`);
  const { builtin, command, args, env, allow, risky, targets } = raw;
  if (!isNameList(allow)) throw new Error(`${where}.allow must be a list of tool names`);
  if (risky !== undefined) {
    if (!isNameList(risky)) throw new Error(`${where}.risky must be a list of tool names`);
    const stray = risky.find((t) => !allow.includes(t));
    if (stray) throw new Error(`${where}.risky: "${stray}" is not in allow`);
  }
  const lists = risky === undefined ? { allow } : { allow, risky };
  if (builtin !== undefined) {
    if (builtin === 'mac-actions') return { builtin, targets: parseMacTargets(targets, `${where}.targets`), ...lists };
    if (typeof builtin === 'string' && builtins.includes(builtin)) return { builtin, ...lists };
    throw new Error(`${where}.builtin must be one of: ${['mac-actions', ...builtins].join(', ')}`);
  }
  if (typeof command !== 'string' || !command.trim()) throw new Error(`${where} needs "command" or "builtin"`);
  if (args !== undefined && !(Array.isArray(args) && args.every((a) => typeof a === 'string'))) {
    throw new Error(`${where}.args must be a list of strings`);
  }
  if (env !== undefined && !(Array.isArray(env) && env.every((e) => typeof e === 'string' && /^[A-Z_][A-Z0-9_]*$/.test(e)))) {
    throw new Error(`${where}.env must be a list of variable names (values go in .env)`);
  }
  return { command, ...(args ? { args: args as string[] } : {}), ...(env ? { env: env as string[] } : {}), ...lists };
}

/** Validates raw JSON from `panel.config.json`. Throws with a readable message on bad input. */
export function parsePanelConfig(raw: unknown, options: { builtins?: readonly string[] } = {}): PanelConfig {
  const builtins = options.builtins ?? [];
  if (!isObject(raw) || !Array.isArray(raw.buttons)) throw new Error('panel config: "buttons" must be an array');
  const rawServers = raw.servers ?? {};
  if (!isObject(rawServers)) throw new Error('panel config: "servers" must be an object');
  const servers: Record<string, ServerConfig> = {};
  for (const [name, s] of Object.entries(rawServers)) servers[name] = parseServer(name, s, builtins);

  const seen = new Set<string>();
  const buttons = raw.buttons.map((b, i): PanelButton => {
    const where = `panel config: buttons[${i}]`;
    if (!isObject(b)) throw new Error(`${where} must be an object`);
    const { id, label, tool, icon, args } = b;
    if (typeof id !== 'string' || !ID.test(id)) throw new Error(`${where}.id must be lower-case letters, digits or "-"`);
    if (seen.has(id)) throw new Error(`${where}.id "${id}" is used twice`);
    seen.add(id);
    if (typeof label !== 'string' || !label.trim()) throw new Error(`${where}.label is required`);
    if (typeof tool !== 'string' || !/^[^/]+\/[^/]+$/.test(tool)) throw new Error(`${where}.tool must look like "server/tool"`);
    const { server, name } = splitTool(tool);
    if (!servers[server]) throw new Error(`${where}.tool: no server "${server}" in servers`);
    if (!servers[server].allow.includes(name)) throw new Error(`${where}.tool: "${name}" is not in servers.${server}.allow`);
    if (icon !== undefined && typeof icon !== 'string') throw new Error(`${where}.icon must be a string`);
    if (args !== undefined && !isObject(args)) throw new Error(`${where}.args must be an object`);
    return { id, label, tool, ...(args ? { args } : {}), ...(icon !== undefined ? { icon } : {}) };
  });
  return { servers, buttons };
}

export function loadPanelConfig(path: string): PanelConfig {
  return parsePanelConfig(JSON.parse(readFileSync(path, 'utf8')));
}

/** A tool is risky when config says so. The MCP hub also treats tools that declare `destructiveHint` as risky. */
export function isRiskyInConfig(config: PanelConfig, tool: string): boolean {
  const { server, name } = splitTool(tool);
  return config.servers[server]?.risky?.includes(name) ?? false;
}
