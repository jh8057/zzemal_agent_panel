import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRootEnv, ROOT_ENV_FILE } from './env.js';

const KEY = 'PANEL_TEST_PORT';

describe('loadRootEnv', () => {
  afterEach(() => {
    delete process.env[KEY];
  });

  it('points at the repo-root .env', () => {
    const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
    expect(ROOT_ENV_FILE).toBe(join(repoRoot, '.env'));
  });

  it('loads values from the file', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'panel-env-')), '.env');
    writeFileSync(file, `${KEY}=9123\n`);
    expect(loadRootEnv(file)).toBe(true);
    expect(process.env[KEY]).toBe('9123');
  });

  it('keeps a value already set in the shell', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'panel-env-')), '.env');
    writeFileSync(file, `${KEY}=9123\n`);
    process.env[KEY] = '7000';
    loadRootEnv(file);
    expect(process.env[KEY]).toBe('7000');
  });

  it('does nothing when the file is missing', () => {
    expect(loadRootEnv(join(tmpdir(), 'no-such-dir-xyz', '.env'))).toBe(false);
    expect(process.env[KEY]).toBeUndefined();
  });
});
