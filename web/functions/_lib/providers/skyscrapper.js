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
const DAY = 24 * 3600 * 1000;
const keyOf = (env) => env.RAPID_API_KEY || env.RAPIDAPI_KEY;

const period = (env) => (env.SKY_CAP_PERIOD === 'month' ? new Date().toISOString().slice(0, 7) : 'total');
const capOf = (env) => Math.max(0, Number(env.SKY_REQUEST_CAP) || 20);

export class CapReached extends Error {}

/** One counted request. Throws CapReached when the cap is used up. */
async function call(env, path, qs) {
  const st = env.__store, per = period(env), cap = capOf(env);
  if (st.used(per) >= cap) throw new CapReached();
  st.inc(per, path + ' ' + new URLSearchParams(qs).toString().slice(0, 120));
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch(`https://${HOST}${path}?${new URLSearchParams(qs)}`, { headers: { 'x-rapidapi-key': keyOf(env), 'x-rapidapi-host': HOST }, signal: ctl.signal });
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
    if (!r.ok) throw new ProviderError('skyscrapper', `Sky Scrapper answered ${r.status}${r.status === 403 ? ' (key not subscribed to Sky Scrapper?)' : r.status === 429 ? ' (quota used up)' : ''}`, r.status === 429 ? 429 : 502);
    return j;
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    throw new ProviderError('skyscrapper', e.name === 'AbortError' ? 'Sky Scrapper timed out' : 'Sky Scrapper not reachable');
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
  const j = await call(env, '/api/v1/flights/searchAirport', { query: q, locale: 'en-US' });
  const list = j?.data || [];
  const pick = list.find((x) => x.navigation?.entityType === 'CITY' && placeOf(x)) || list.find((x) => placeOf(x));
  const v = pick ? placeOf(pick) : null;
  env.__store.set('raw:' + ck, { topKeys: Object.keys(j || {}), count: list.length, first: list[0] }); // keep the real shape for inspection
  if (!v) return null; // never cache a failed lookup
  env.__store.set(ck, v);
  return v;
}

/** One flight search; if Sky Scrapper says "incomplete", ONE counted follow-up poll with the sessionId. */
export async function searchFlights(env, o, d, { depart, ret, cabin, adults, currency }) {
  const j = await call(env, '/api/v2/flights/searchFlights', { originSkyId: o.skyId, destinationSkyId: d.skyId, originEntityId: o.entityId, destinationEntityId: d.entityId, date: depart, returnDate: ret, cabinClass: cabin, adults: String(adults), sortBy: 'best', currency, market: 'en-US', countryCode: 'US' });
  const ctx = j?.data?.context;
  if (ctx?.status === 'incomplete' && ctx.sessionId && !(j.data.itineraries || []).length) {
    try { const j2 = await call(env, '/api/v2/flights/searchIncomplete', { sessionId: ctx.sessionId }); if (j2?.data) return j2; } catch (e) { if (!(e instanceof CapReached)) throw e; }
  }
  return j;
}

const leg = (l) => l ? ({ from: l.origin?.displayCode || null, to: l.destination?.displayCode || null, departAt: l.departure || null, arriveAt: l.arrival || null, durationMin: l.durationInMinutes ?? null, stops: l.stopCount ?? null, airline: l.carriers?.marketing?.[0]?.name || null }) : null;
/** Common result shape for every live provider. Times are local to each airport ("2026-12-20T14:30:00"). */
export function normalise(j, depart, ret) {
  const its = j?.data?.itineraries || [];
  const offers = its.filter((i) => Number.isFinite(i.price?.raw)).map((i) => ({ depart, return: ret, price: i.price.raw, priceText: i.price.formatted || null, out: leg(i.legs?.[0]), back: leg(i.legs?.[1]), tags: i.tags || [] }));
  offers.sort((a, b) => a.price - b.price);
  return { offers: offers.slice(0, 5), incomplete: j?.data?.context?.status === 'incomplete' };
}

export default {
  id: 'skyscrapper', kind: 'flights_live', requires: ['RAPID_API_KEY', '__store'],
  async run(env, p) {
    const per = period(env), cap = capOf(env), st = env.__store;
    const quota = () => ({ used: st.used(per), cap });
    const origin = String(p.origin || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    const destQ = CITY[String(p.destination || 'tokyo').toLowerCase()] || String(p.destination || '').replace(/[^A-Za-z ]/g, '').slice(0, 30);
    const depart = String(p.depart || ''), ret = String(p.return || '');
    if (origin.length !== 3 || !destQ || !/^\d{4}-\d{2}-\d{2}$/.test(depart) || !/^\d{4}-\d{2}-\d{2}$/.test(ret)) return { provider: 'skyscrapper', offers: [], notes: ['bad_params'], quota: quota() };
    const cabin = CABIN[String(p.cabin || 'economy').toLowerCase()] || 'economy';
    const adults = Math.max(1, Math.min(9, Number(p.adults) || 1)), currency = String(p.currency || 'USD').toUpperCase().slice(0, 3);
    const sk = `search:${origin}:${destQ.toLowerCase()}:${depart}:${ret}:${cabin}:${adults}:${currency}`;
    const base = { provider: 'skyscrapper', origin, destination: destQ };
    const cached = st.get(sk);
    if (cached && Date.now() - Date.parse(cached.at) < DAY) return { ...base, ...cached.value, fromCache: true, cachedAt: cached.at, quota: quota() };
    try {
      const o = await resolvePlace(env, origin), d = await resolvePlace(env, destQ);
      if (!o || !d) return { ...base, offers: [], notes: ['Sky Scrapper did not know one of the airports.'], quota: quota() };
      const j = await searchFlights(env, o, d, { depart, ret, cabin, adults, currency });
      const n = normalise(j, depart, ret);
      const out = { offers: n.offers, incomplete: n.incomplete, notes: n.offers.length ? ['Live prices from Sky Scrapper. The exact price and conditions are confirmed on the booking site at payment.'] : ['Sky Scrapper found no flights for these dates.'], checked_at: new Date().toISOString() };
      if (n.offers.length) st.set(sk, out); // never cache an empty or failed answer
      return { ...base, ...out, quota: quota() };
    } catch (e) {
      if (e instanceof CapReached) return { ...base, offers: [], capped: true, notes: [`Live flight checks are used up (${cap} of ${cap}). Showing the cached Aviasales fares instead.`], quota: quota() };
      throw e;
    }
  },
};
