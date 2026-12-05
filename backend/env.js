// Minimal .env loader (no dependencies). Lines: KEY=value.
//  - .env          secrets (LLM_API_KEY) and defaults; never committed. Existing environment variables win.
//  - settings.env  non-secret overrides (model, timeouts); may be committed. It cannot set LLM_API_KEY.
import { readFileSync, existsSync } from 'node:fs';
export function loadEnv(file = '.env', { override = false, forbid = [] } = {}) {
  if (!existsSync(file)) return false;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || forbid.includes(m[1])) continue;
    if (override || process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return true;
}
export function loadAllEnv() {
  loadEnv('.env');
  loadEnv('settings.env', { override: true, forbid: ['LLM_API_KEY'] });
}
