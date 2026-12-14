import { readFileSync } from 'node:fs';

/** One button on the Panel tab. */
export type PanelButton = {
  id: string;
  label: string;
  /** Tool the button runs. Phase 1: a fake tool name such as `fake.briefing`. */
  tool: string;
  icon?: string;
};

export type PanelConfig = { buttons: PanelButton[] };

const ID = /^[a-z0-9][a-z0-9-]*$/;

/** Validates raw JSON from `panel.config.json`. Throws with a readable message on bad input. */
export function parsePanelConfig(raw: unknown): PanelConfig {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { buttons?: unknown }).buttons)) {
    throw new Error('panel config: "buttons" must be an array');
  }
  const seen = new Set<string>();
  const buttons = (raw as { buttons: unknown[] }).buttons.map((b, i): PanelButton => {
    const where = `panel config: buttons[${i}]`;
    if (!b || typeof b !== 'object') throw new Error(`${where} must be an object`);
    const { id, label, tool, icon } = b as Record<string, unknown>;
    if (typeof id !== 'string' || !ID.test(id)) throw new Error(`${where}.id must be lower-case letters, digits or "-"`);
    if (seen.has(id)) throw new Error(`${where}.id "${id}" is used twice`);
    seen.add(id);
    if (typeof label !== 'string' || !label.trim()) throw new Error(`${where}.label is required`);
    if (typeof tool !== 'string' || !tool.trim()) throw new Error(`${where}.tool is required`);
    if (icon !== undefined && typeof icon !== 'string') throw new Error(`${where}.icon must be a string`);
    return icon === undefined ? { id, label, tool } : { id, label, tool, icon };
  });
  return { buttons };
}

export function loadPanelConfig(path: string): PanelConfig {
  return parsePanelConfig(JSON.parse(readFileSync(path, 'utf8')));
}
