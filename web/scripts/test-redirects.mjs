// Checks public/_redirects. Static mode (default): every target page exists in dist/.
// Live mode: BASE_URL=https://xxx.pages.dev npm run test:redirects  -> fetches every old URL,
// expects 301 and a 200 at the target. Targets owned by later modules are reported as pending.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const web = fileURLToPath(new URL('../', import.meta.url));
const PENDING = new Set(['/guides/', '/about/', '/contact/', '/privacy/']); // 1-m6
const pendingPath = (t) => PENDING.has(t) || t.startsWith('/guides/');
const rules = readFileSync(web + 'public/_redirects', 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(' '));
let fail = 0, pending = 0, ok = 0;
for (const [from, to] of rules) {
  const path = to.split('?')[0];
  if (pendingPath(path)) { pending++; continue; }
  if (process.env.BASE_URL) {
    const r = await fetch(process.env.BASE_URL + from, { redirect: 'manual' });
    const loc = r.headers.get('location') ?? '';
    const t = await fetch(new URL(loc, process.env.BASE_URL), { redirect: 'manual' });
    if (r.status !== 301 || t.status !== 200) { fail++; console.log('FAIL', from, r.status, loc, t.status); } else ok++;
  } else if (!existsSync(web + 'dist' + path + 'index.html') && !existsSync(web + 'dist' + path.replace(/\/$/, ''))) { fail++; console.log('FAIL', from, '->', to, '(target not built)'); } else ok++;
}
console.log(`${ok} ok, ${pending} pending (guides/static pages, 1-m6), ${fail} failing`);
process.exit(fail ? 1 : 0);
