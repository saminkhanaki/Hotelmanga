// Checks that your SerpApi key works. Makes AT MOST 1 real search (counts against your 250 a month). A repeat of the same search is free (saved on disk).
// Usage: node scripts/test-serpapi.mjs [path-to-.env]      The key is never printed.
import { readEnv, makeStore } from './sky-store.mjs';
import { searchOnce, normalise, airportsFor } from '../functions/_lib/providers/serpapi.js';
import { asList } from '../functions/_lib/providers/live-common.js';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const path = [process.argv[2], here('../.env'), here('../../.env'), (process.env.USERPROFILE || '') + '\\Downloads\\.env'].find((p) => p && existsSync(p));
const env = readEnv(path);
if (!env.SERPAPI_KEY) { console.log('No SERPAPI_KEY found in your .env file' + (path ? ` (${path})` : ' (no .env file found)') + '. Nothing was sent.'); process.exit(1); }
env.__store = makeStore(); console.log('Key found (not shown). Using', path);
const month = 'serpapi:' + new Date().toISOString().slice(0, 7), before = env.__store.used(month);
console.log(`SerpApi searches used this month on this computer: ${before} of ${env.SERPAPI_CAP || 250}`);
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10), depart = day(60), ret = day(70);
const dep = airportsFor('LON'), arr = airportsFor('TYO');
console.log(`Search: London (${dep}) -> Tokyo (${arr}) ${depart} / ${ret}, economy, 1 adult, round trip, USD`);
try {
  const j = await searchOnce(env, { origin: dep, dest: arr, depart, ret });
  console.log('Top-level keys:', Object.keys(j || {}), '| status:', j?.search_metadata?.status, '| best:', asList(j?.best_flights).length, '| other:', asList(j?.other_flights).length);
  const n = normalise(j, null, depart, ret);
  const o = n.offers[0];
  if (o) { console.log(`Cheapest: price ${o.price} (as returned for 1 adult)`); console.log(' going :', JSON.stringify(o.out)); console.log(' has departure_token for the return flights:', !!(asList(j.best_flights)[0] || asList(j.other_flights)[0])?.departure_token); }
  else console.log('Nothing usable. First 400 characters:', JSON.stringify(j).slice(0, 400));
} catch (e) { console.log('Error:', e.message || e);
  console.log('(An error answer is not charged by SerpApi, and it is given back in the counter.)'); }
console.log(`Done. Searches used in this run: ${env.__store.used(month) - before}. Raw answer saved in web\\.cache\\skyscrapper.json`);
