// Local helpers for the Sky Scrapper live-flight connector (Node only, never used on the hosted site).
// - readEnv(): reads a .env file (the key is kept in memory, never printed)
// - makeStore(): disk cache + request counter in web/.cache/skyscrapper.json, shared by the planner server and the test script
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

export function readEnv(path) {
  const env = {};
  if (path && existsSync(path)) for (const l of readFileSync(path, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*)$/); if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, ''); }
  return env;
}

const FILE = fileURLToPath(new URL('../.cache/skyscrapper.json', import.meta.url));
export function makeStore(file = FILE) {
  const load = () => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return { used: {}, cache: {}, log: [] }; } };
  const save = (d) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(d, null, 1)); };
  return {
    file,
    get(key) { return load().cache[key] ?? null; },
    set(key, value) { const d = load(); d.cache[key] = { at: new Date().toISOString(), value }; save(d); },
    used(period) { return load().used[period] || 0; },
    /** gives one request back (used when the API never answered) */
    dec(period) { const d = load(); d.used[period] = Math.max(0, (d.used[period] || 0) - 1); save(d); },
    /** counts one real API request (called BEFORE the request, so failures count too, like the real quota) */
    inc(period, what) { const d = load(); d.used[period] = (d.used[period] || 0) + 1; d.log = [...(d.log || []), { at: new Date().toISOString(), what }].slice(-200); save(d); return d.used[period]; },
  };
}
