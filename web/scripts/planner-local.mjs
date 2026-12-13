// Local test server: serves the built site (web/dist) and the /api/* connectors with keys from a .env file.
// Usage:  node scripts/planner-local.mjs [path-to-.env] [--port=4322]
// Keys are read into memory only. They are never printed, never written, never sent to the browser.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from '../functions/_lib/api.js';
import { makeStore } from './sky-store.mjs';

const args = process.argv.slice(2);
const envPath = args.find((a) => !a.startsWith('--')) || process.env.HM_ENV_FILE;
const port = +(args.find((a) => a.startsWith('--port='))?.slice(7) || 4322);
const env = {};
if (envPath && existsSync(envPath)) for (const l of readFileSync(envPath, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*)$/); if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, ''); }
else console.log('No .env file given: the planner runs in offline mode (no live prices, flights, ratings or chat).');
env.__store = makeStore(); // disk cache + request counter for the live-flight connector (web/.cache, not committed)
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.xml': 'application/xml', '.txt': 'text/plain' };

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname.startsWith('/api/')) {
    const body = req.method === 'POST' ? await new Promise((ok) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => ok(b)); }) : undefined;
    const r = await handleApi(new Request(url, { method: req.method, headers: { 'content-type': 'application/json' }, body }), env);
    res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text());
  }
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  let f = join(dist, p); if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!existsSync(f)) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(existsSync(join(dist, '404.html')) ? readFileSync(join(dist, '404.html')) : 'Not found'); }
  res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
}).listen(port, () => {
  const on = Object.keys(env).filter((k) => /KEY|TOKEN/.test(k)).length;
  console.log(`HotelManga planner test: http://localhost:${port}/planner/   (${on} keys loaded, none are shown)`);
});
