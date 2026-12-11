// Checks that your Sky Scrapper key works. Makes AT MOST 2 real requests (they count against your 20 free ones).
// Usage: node scripts/test-skyscrapper.mjs [path-to-.env]      The key is never printed.
import { readEnv, makeStore } from './sky-store.mjs';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const given = process.argv[2];
const path = [given, here('../.env'), here('../../.env'), (process.env.USERPROFILE || '') + '\\Downloads\\.env'].find((p) => p && existsSync(p));
const env = readEnv(path); const key = env.RAPID_API_KEY || env.RAPIDAPI_KEY;
if (!key) { console.log('No RAPID_API_KEY found in your .env file' + (path ? ` (${path})` : ' (no .env file found)') + '. Nothing was sent.'); process.exit(1); }
console.log('Key found (not shown). Using', path);
const HOST = 'sky-scrapper.p.rapidapi.com', store = makeStore(), cap = Number(env.SKY_REQUEST_CAP) || 20;
console.log(`Requests used so far (this computer): ${store.used('total')} of ${cap}`);
async function get(p, qs, what) {
  if (store.used('total') >= cap) { console.log('Hard cap reached, nothing sent.'); process.exit(1); }
  store.inc('total', 'test ' + what);
  const r = await fetch(`https://${HOST}${p}?${new URLSearchParams(qs)}`, { headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': HOST } });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  console.log(`${what}: HTTP ${r.status}`); if (!r.ok) { console.log(t.slice(0, 300)); process.exit(1); } return j;
}
const air = await get('/api/v1/flights/searchAirport', { query: 'Tokyo', locale: 'en-US' }, 'request 1/2 searchAirport "Tokyo"');
const tk = (air?.data || []).find((x) => x.navigation?.entityType === 'CITY') || air?.data?.[0];
console.log('Found:', tk ? `${tk.presentation?.title} skyId=${tk.skyId} entityId=${tk.entityId}` : 'nothing');
if (!tk) process.exit(1);
const d = new Date(Date.now() + 60 * 86400000), r = new Date(Date.now() + 70 * 86400000), iso = (x) => x.toISOString().slice(0, 10);
// London (example ids from the Sky Scrapper documentation) -> Tokyo, 10 days, economy, 1 adult
const fl = await get('/api/v2/flights/searchFlights', { originSkyId: 'LOND', originEntityId: '27544008', destinationSkyId: tk.skyId, destinationEntityId: String(tk.entityId), date: iso(d), returnDate: iso(r), cabinClass: 'economy', adults: '1', sortBy: 'best', currency: 'USD', market: 'en-US', countryCode: 'US' }, `request 2/2 searchFlights LOND -> Tokyo ${iso(d)} / ${iso(r)}`);
console.log('Search status:', fl?.data?.context?.status, '| itineraries:', fl?.data?.itineraries?.length ?? 0);
for (const i of (fl?.data?.itineraries || []).slice(0, 3)) {
  const [o, b] = i.legs || [];
  console.log(`- ${i.price?.formatted} | out ${o?.origin?.displayCode}->${o?.destination?.displayCode} ${o?.departure} -> ${o?.arrival}, stops ${o?.stopCount} | back ${b?.departure} -> ${b?.arrival}, stops ${b?.stopCount} | ${o?.carriers?.marketing?.[0]?.name}`);
}
if (!(fl?.data?.itineraries || []).length) console.log('No itineraries (the key works but this search returned nothing). Raw message:', JSON.stringify(fl?.message || fl?.data?.context || {}).slice(0, 300));
console.log(`Done. Requests used now: ${store.used('total')} of ${cap}.`);
