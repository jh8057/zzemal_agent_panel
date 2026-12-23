import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { VERSION } from './version.js';

it.each(['../../../package.json', '../package.json', '../../web/package.json'])('matches the version in %s', (path) => {
  const pkg = JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as { version: string };
  expect(pkg.version).toBe(VERSION);
});
