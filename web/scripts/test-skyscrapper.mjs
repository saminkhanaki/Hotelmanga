// Checks that your Sky Scrapper key works and shows what the API really returns.
// Makes AT MOST 2 real requests (they count against your free ones); airport lookups are cached on disk, so a second run costs 1 or 0.
// Usage: node scripts/test-skyscrapper.mjs [path-to-.env]      The key is never printed.
import { readEnv, makeStore } from './sky-store.mjs';
import { resolvePlace, searchFlights, normalise } from '../functions/_lib/providers/skyscrapper.js';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const given = process.argv[2];
const path = [given, here('../.env'), here('../../.env'), (process.env.USERPROFILE || '') + '\\Downloads\\.env'].find((p) => p && existsSync(p));
const env = readEnv(path);
if (!(env.RAPID_API_KEY || env.RAPIDAPI_KEY)) { console.log('No RAPID_API_KEY found in your .env file' + (path ? ` (${path})` : ' (no .env file found)') + '. Nothing was sent.'); process.exit(1); }
env.__store = makeStore(); env.SKY_REQUEST_CAP = env.SKY_REQUEST_CAP || '20';
console.log('Key found (not shown). Using', path);
const used = () => env.__store.used('total');
console.log(`Requests used so far (this computer): ${used()} of ${env.SKY_REQUEST_CAP}`);
const start = used();
const trim = (x) => JSON.stringify(x, null, 1).slice(0, 1500);
try {
  const tk = await resolvePlace(env, 'Tokyo');
  const raw = env.__store.get('raw:place:tokyo')?.value;
  console.log('Airport search "Tokyo": top-level keys =', raw?.topKeys, '| results =', raw?.count);
  console.log('First result (trimmed):', trim(raw?.first));
  console.log('Using ids:', tk ? JSON.stringify(tk) : 'NONE FOUND');
  if (!tk) { console.log(`Stopped. Requests used in this run: ${used() - start}. Send the output above to Claude.`); process.exit(1); }
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10), depart = day(60), ret = day(70);
  console.log(`Flight search London -> Tokyo ${depart} / ${ret} (economy, 1 adult)`);
  const { j, polled } = await searchFlights(env, { skyId: 'LOND', entityId: '27544008' }, tk, { depart, ret, cabin: 'economy', adults: 1, currency: 'USD' });
  console.log('Top-level keys:', Object.keys(j || {}), '| data keys:', Object.keys(j?.data || {}), '| context:', JSON.stringify(j?.data?.context || {}).replace(/"sessionId":"[^"]*"/, '"sessionId":"..."'));
  const n = normalise(j, depart, ret);
  console.log('Follow-up poll used:', polled);
  console.log('Itineraries:', j?.data?.itineraries?.length ?? 0, '| usable:', n.offers.length);
  for (const o of n.offers.slice(0, 3)) console.log(`- $${Math.round(o.price)} | going ${o.out?.from}->${o.out?.to} ${o.out?.departAt} -> ${o.out?.arriveAt}, stops ${o.out?.stops} | return ${o.back?.departAt} -> ${o.back?.arriveAt}, stops ${o.back?.stops} | ${o.out?.airline}`);
  if (!n.offers.length) console.log('Nothing usable. First itinerary or message (trimmed):', trim(j?.data?.itineraries?.[0] || j?.message || j));
} catch (e) {
  console.log('Error:', e.message || e);
}
console.log(`Done. Requests used in this run: ${used() - start}. Total now: ${used()} of ${env.SKY_REQUEST_CAP}.`);
