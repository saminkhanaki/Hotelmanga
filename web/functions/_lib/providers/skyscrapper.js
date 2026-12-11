// Sky Scrapper (RapidAPI) live flights: real prices, departure/arrival times and stops.
// Kind 'flights_live'. Any other live provider (for example Kayak later) can implement the same
//   run(env, {origin, destination, depart, return, adults, cabin, currency}) -> normalised result (see normalise()).
// Safety: the free plan has only 20 requests in total. So this provider
//   - works only where env.__store exists (the local test server / test script: disk cache + counter). The hosted site has no store, so it never calls the API;
//   - counts every real request in the store and refuses when the hard cap is reached (env.SKY_REQUEST_CAP, default 20);
//   - caches every answer on disk (airport ids forever, searches 24 h), so the same route/date costs nothing the second time.
import { ProviderError } from '../util.js';

const HOST = 'sky-scrapper.p.rapidapi.com';
const CITY = { tokyo: 'Tokyo', osaka: 'Osaka' };
const CABIN = { economy: 'economy', 'premium economy': 'premium_economy', 'business / first': 'business', business: 'business', first: 'first' };
const NAME = { IST: 'Istanbul', LON: 'London', DXB: 'Dubai', NYC: 'New York', SIN: 'Singapore', PAR: 'Paris', BER: 'Berlin', FRA: 'Frankfurt', DOH: 'Doha', THR: 'Tehran', LAX: 'Los Angeles', SYD: 'Sydney', YTO: 'Toronto', AMS: 'Amsterdam', MAD: 'Madrid', ROM: 'Rome', MOW: 'Moscow', DEL: 'Delhi', BKK: 'Bangkok' };
// ids from the Sky Scrapper docs: no request needed
const SEED = { 'place:london': { skyId: 'LOND', entityId: '27544008', title: 'London' } };
const DAY = 24 * 3600 * 1000;
const keyOf = (env) => env.RAPID_API_KEY || env.RAPIDAPI_KEY;

const period = (env) => (env.SKY_CAP_PERIOD === 'month' ? new Date().toISOString().slice(0, 7) : 'total');
const capOf = (env) => Math.max(0, Number(env.SKY_REQUEST_CAP) || 20);

export class CapReached extends Error {}

/** One counted request. Throws CapReached when the cap is used up.
 *  - A finished ("complete") answer is saved on disk exactly as received (resp:...), so a parsing problem or a second press never costs a second request.
 *  - env.__budget limits how many real requests ONE check may make (airport lookup + search + one follow-up).
 *  - The counter goes up before the request; it is given back when no answer came (not reachable, timeout) or RapidAPI refused it (403, 429, 5xx).
 *  Errors say which step failed and what the API answered (never the key). */
async function call(env, path, qs) {
  const st = env.__store, per = period(env), cap = capOf(env), step = path.split('/').pop();
  const rk = 'resp:' + path + '?' + new URLSearchParams(Object.entries(qs).sort()).toString();
  const saved = st.get(rk); if (saved && Date.now() - Date.parse(saved.at) < DAY) return saved.value;
  if (env.__budget && env.__budget.left <= 0) throw new ProviderError('skyscrapper', `${step}: safety stop, this check already used its ${env.__budget.max} requests`, 429);
  if (st.used(per) >= cap) throw new CapReached();
  if (env.__budget) env.__budget.left--;
  st.inc(per, path + ' ' + new URLSearchParams(qs).toString().slice(0, 120));
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 25000);
  const fail = (msg, status, refund) => { if (refund) st.dec(per); console.log(`[skyscrapper] ${step} failed: ${msg}`); return new ProviderError('skyscrapper', `${step}: ${msg}`, status); };
  try {
    const r = await fetch(`https://${HOST}${path}?${new URLSearchParams(qs)}`, { headers: { 'x-rapidapi-key': keyOf(env), 'x-rapidapi-host': HOST }, signal: ctl.signal });
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
    const apiMsg = String(j?.message?.[0]?.message || j?.message || j?.error?.message || j?.error || text || '').replace(/\s+/g, ' ').slice(0, 160);
    if (!r.ok) throw fail(`HTTP ${r.status}${r.status === 403 ? ' (key not subscribed to Sky Scrapper?)' : r.status === 429 ? ' (quota or rate limit)' : ''} ${apiMsg}`.trim(), r.status === 429 ? 429 : 502, r.status === 403 || r.status === 429 || r.status >= 500);
    if (j?.status === false) throw fail(`the API said no: ${apiMsg}`, 502, false);
    // keep what was really received, for offline inspection (itineraries cut to 12 to keep the file small); only finished answers are reused
    const keep = j?.data && Array.isArray(j.data.itineraries) && j.data.itineraries.length > 12 ? { ...j, data: { ...j.data, itineraries: j.data.itineraries.slice(0, 12) } } : j;
    if (j?.data?.context?.status === 'complete' || step === 'searchAirport') st.set(rk, keep); else st.set('raw:last:' + step, keep);
    return j;
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    throw fail(e.name === 'AbortError' ? 'timed out after 25 s' : 'not reachable (' + (e.cause?.code || e.message || 'network') + ')', 502, true);
  } finally { clearTimeout(t); }
}

/** Real shape (seen 2026-12-12): data[] items have NO top-level skyId; the ids sit in navigation.relevantFlightParams (and navigation.entityId). */
export function placeOf(x) {
  const rp = x?.navigation?.relevantFlightParams || {};
  const skyId = x?.skyId || rp.skyId || x?.presentation?.skyId || null;
  const entityId = x?.entityId || rp.entityId || x?.navigation?.entityId || null;
  return skyId && entityId ? { skyId, entityId: String(entityId), title: x?.presentation?.title || rp.localizedName || null } : null;
}
/** {skyId, entityId} for a code or city name. Cached forever on disk (together with the raw first result, for inspection). */
export async function resolvePlace(env, query) {
  const q = String(query).trim(); const ck = 'place:' + q.toLowerCase();
  const hit = env.__store.get(ck); if (hit) return hit.value;
  if (SEED[ck]) return SEED[ck];
  const j = await call(env, '/api/v1/flights/searchAirport', { query: q, locale: 'en-US' });
  const list = j?.data || [];
  const pick = list.find((x) => x.navigation?.entityType === 'CITY' && placeOf(x)) || list.find((x) => placeOf(x));
  const v = pick ? placeOf(pick) : null;
  env.__store.set('raw:' + ck, { topKeys: Object.keys(j || {}), count: list.length, first: list[0] }); // keep the real shape for inspection
  if (!v) return null; // never cache a failed lookup
  env.__store.set(ck, v);
  return v;
}

/** One flight search. If Sky Scrapper says "incomplete", wait a few seconds INSIDE this call and make ONE follow-up request.
 *  Never more than 2 requests, so one check costs at most 2 (plus a one-time airport lookup).
 *  Returns {j, polled, capHit}; the answer with more itineraries wins, so partial results are kept. */
export async function searchFlights(env, o, d, { depart, ret, cabin, adults, currency }) {
  let j = await call(env, '/api/v2/flights/searchFlights', { originSkyId: o.skyId, destinationSkyId: d.skyId, originEntityId: o.entityId, destinationEntityId: d.entityId, date: depart, returnDate: ret, cabinClass: cabin, adults: String(adults), sortBy: 'best', currency, market: 'en-US', countryCode: 'US' });
  const ctx = j?.data?.context; let polled = false, capHit = false;
  if (ctx?.sessionId && ctx.status === 'incomplete') {
    await new Promise((r) => setTimeout(r, Number(env.SKY_POLL_DELAY_MS ?? 4000)));
    try {
      const j2 = await call(env, '/api/v2/flights/searchIncomplete', { sessionId: ctx.sessionId }); polled = true;
      if (j2?.data && asList(j2.data.itineraries).length >= asList(j?.data?.itineraries).length) j = j2;
    } catch (e) { if (e instanceof CapReached) capHit = true; else if (!asList(j?.data?.itineraries).length) throw e; }
  }
  return { j, polled, capHit };
}

/** Sky Scrapper sometimes sends lists as objects, null or not at all: always give back a plain array. */
export const asList = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []);
const leg = (l) => l ? ({ from: l.origin?.displayCode || null, to: l.destination?.displayCode || null, departAt: l.departure || null, arriveAt: l.arrival || null, durationMin: l.durationInMinutes ?? null, stops: l.stopCount ?? null, airline: l.carriers?.marketing?.[0]?.name || null }) : null;
/** Common result shape for every live provider. Times are local to each airport ("2026-12-20T14:30:00"). */
export function normalise(j, depart, ret) {
  const its = asList(j?.data?.itineraries);
  const offers = its.filter((i) => Number.isFinite(i?.price?.raw)).map((i) => { const lg = asList(i.legs); return { depart, return: ret, price: i.price.raw, priceText: i.price.formatted || null, out: leg(lg[0]), back: leg(lg[1]), tags: asList(i.tags) }; });
  offers.sort((a, b) => a.price - b.price);
  return { offers: offers.slice(0, 5), incomplete: j?.data?.context?.status === 'incomplete' };
}

export default {
  id: 'skyscrapper', kind: 'flights_live', requires: ['RAPID_API_KEY', '__store'],
  /** result.state: ok | none (really no flights) | loading (search still running, try again later) | capped (cap reached) | unknown_airport */
  async run(env0, p) {
    const env = { ...env0, __budget: { left: 3, max: 3 } };
    const per = period(env), cap = capOf(env), st = env.__store;
    const quota = () => ({ used: st.used(per), cap });
    const origin = String(p.origin || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    const destQ = CITY[String(p.destination || 'tokyo').toLowerCase()] || String(p.destination || '').replace(/[^A-Za-z ]/g, '').slice(0, 30);
    const depart = String(p.depart || ''), ret = String(p.return || '');
    if (origin.length !== 3 || !destQ || !/^\d{4}-\d{2}-\d{2}$/.test(depart) || !/^\d{4}-\d{2}-\d{2}$/.test(ret)) return { provider: 'skyscrapper', state: 'unknown_airport', offers: [], notes: ['bad_params'], quota: quota() };
    const cabin = CABIN[String(p.cabin || 'economy').toLowerCase()] || 'economy';
    const adults = Math.max(1, Math.min(9, Number(p.adults) || 1)), currency = String(p.currency || 'USD').toUpperCase().slice(0, 3);
    const originQ = NAME[origin] || origin;
    const sk = `search:${origin}:${destQ.toLowerCase()}:${depart}:${ret}:${cabin}:${adults}:${currency}`;
    const base = { provider: 'skyscrapper', origin, destination: destQ, adults, cabin, currency };
    const cached = st.get(sk);
    if (cached) { const age = Date.now() - Date.parse(cached.at), ttl = cached.value.state === 'none' ? 3600 * 1000 : cached.value.incomplete ? 600 * 1000 : DAY; if (age < ttl) return { ...base, ...cached.value, fromCache: true, cachedAt: cached.at, quota: quota() }; }
    const capped = () => ({ ...base, state: 'capped', offers: [], capped: true, notes: [`Live flight checks are used up (${cap} of ${cap}). Showing the cached Aviasales fares instead.`], quota: quota() });
    try {
      const o = await resolvePlace(env, originQ), d = await resolvePlace(env, destQ);
      if (!o || !d) return { ...base, state: 'unknown_airport', offers: [], notes: ['Sky Scrapper did not know one of the airports.'], quota: quota() };
      const { j, polled, capHit } = await searchFlights(env, o, d, { depart, ret, cabin, adults, currency });
      const its0 = j?.data?.itineraries;
      st.set('raw:lastsearch', { dataKeys: Object.keys(j?.data || {}), itinerariesType: Array.isArray(its0) ? 'array' : typeof its0, context: j?.data?.context, first: asList(its0)[0] }); // so the real shape can be inspected later
      const n = normalise(j, depart, ret);
      const state = n.offers.length ? 'ok' : capHit ? 'capped' : n.incomplete ? 'loading' : 'none';
      const notes = { ok: ['Live prices from Sky Scrapper. Aviasales can show different prices: it uses other sources and updates at other times. The exact price is confirmed on the booking site at payment.'], none: ['Sky Scrapper found no flights for these dates and travellers.'], loading: ['Sky Scrapper was still collecting results. Try again in a few minutes (uses up to 2 more live checks).'], capped: [`The result was still loading and the live checks are used up (${cap} of ${cap}).`] }[state];
      const out = { state, offers: n.offers, incomplete: n.incomplete, polled, passengers: adults, priceIs: 'total', places: { from: o.title, to: d.title }, notes, checked_at: new Date().toISOString() };
      if (state === 'ok' || state === 'none') st.set(sk, out); // partial results (incomplete) are kept for 10 minutes // never cache loading/capped/failed answers
      return { ...base, ...out, quota: quota() };
    } catch (e) {
      if (e instanceof CapReached) return capped();
      throw e;
    }
  },
};
