// Shared helpers for the connector layer. No keys are ever logged or returned.
const cache = new Map(); // in-memory, short lived (per isolate). Provider content is never persisted.
export function memo(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.p;
  const p = Promise.resolve().then(fn);
  cache.set(key, { exp: Date.now() + ttlMs, p });
  p.catch(() => cache.delete(key));
  if (cache.size > 500) for (const k of cache.keys()) { cache.delete(k); if (cache.size < 300) break; }
  return p;
}
export class ProviderError extends Error {
  constructor(provider, message, status = 502) { super(message); this.provider = provider; this.status = status; }
}
export async function fetchJson(provider, url, init = {}, timeoutMs = 12000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    if (!r.ok) throw new ProviderError(provider, `${provider} answered ${r.status}` + (json && json.error && (json.error.message || json.error.type) ? ': ' + String(json.error.message || json.error.type).slice(0, 140) : ''), r.status === 429 ? 429 : 502);
    return json;
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    throw new ProviderError(provider, e.name === 'AbortError' ? `${provider} timed out` : `${provider} not reachable`);
  } finally { clearTimeout(t); }
}
export const tokens = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !['hotel', 'the', 'and', 'inn', 'tokyo', 'kyoto', 'osaka'].includes(w));
/** 0..1 how much of the shorter name appears in the other */
export function nameScore(a, b) {
  const x = tokens(a), y = tokens(b); if (!x.length || !y.length) return 0;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.filter((w) => l.includes(w)).length / s.length;
}

/** Turnstile: when TURNSTILE_SECRET is set, routes that cost money need a valid token. Without the secret the check is off. */
export async function turnstileOk(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token || typeof token !== 'string') return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token.slice(0, 2100), remoteip: ip || '' }) });
    return !!(await r.json()).success;
  } catch { return false; }
}

