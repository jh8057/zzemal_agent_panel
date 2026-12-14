import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Repo-root `.env` (same path from `src/` under tsx and from `dist/` after build). */
export const ROOT_ENV_FILE = fileURLToPath(new URL('../../../.env', import.meta.url));

/**
 * Load the repo-root `.env` into `process.env` if it exists.
 * Variables already set in the shell win, so `PORT=9000 npm start` still overrides the file.
 * Returns true when a file was loaded.
 */
export function loadRootEnv(file: string = ROOT_ENV_FILE): boolean {
  if (!existsSync(file)) return false;
  process.loadEnvFile(file);
  return true;
}
