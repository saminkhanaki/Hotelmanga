// SerpApi, Google Flights engine: live prices, airlines, stops, departure/arrival times.
// Kind 'flights_live', the same provider interface and result shape as skyscrapper.js, so Kayak or another provider can replace it later.
// Safety (paid searches, 250 per month on the free plan):
//   - works only where env.__store exists (local test server / test script: disk cache + counter). The hosted site never calls it;
//   - hard monthly cap (env.SERPAPI_CAP, default 250), counted on disk; clear message when reached;
//   - one check = at most 2 requests (search, then the return flights of the chosen outbound); never retried automatically;
//   - every finished raw answer is saved on disk, so parsing problems or a second press cost nothing.
import { ProviderError } from '../util.js';
import { asList } from './live-common.js';

const HOST = 'https://serpapi.com/search.json';
// Google Flights wants AIRPORT codes (comma-separated lists are fine), not city codes like LON/TYO. The Aviasales link keeps city codes.
const AIRPORTS = { LON: 'LHR,LGW,STN,LTN,LCY', NYC: 'JFK,EWR,LGA', PAR: 'CDG,ORY', IST: 'IST,SAW', MOW: 'SVO,DME,VKO', YTO: 'YYZ,YTZ', ROM: 'FCO,CIA', BKK: 'BKK,DMK', THR: 'IKA,THR', TYO: 'HND,NRT', OSA: 'KIX,ITM' };
const CITY = { tokyo: 'TYO', osaka: 'OSA' };
export const airportsFor = (code) => AIRPORTS[code] || code;
const CLASS = { economy: 1, 'premium economy': 2, 'business / first': 3, business: 3, first: 4 };
const DAY = 24 * 3600 * 1000;
const monthKey = () => 'serpapi:' + new Date().toISOString().slice(0, 7);
const capOf = (env) => Math.max(0, Number(env.SERPAPI_CAP) || 250);
export class CapReached extends Error {}

/** One counted request. Raw finished answers are saved (resp:serp:...) and reused for 24 h at no cost. */
async function call(env, qs, step) {
  const st = env.__store, per = monthKey(), cap = capOf(env);
  const rk = 'resp:serp:' + new URLSearchParams(Object.entries(qs).sort()).toString();
  const saved = st.get(rk); if (saved && Date.now() - Date.parse(saved.at) < DAY) return saved.value;
  if (env.__budget && env.__budget.left <= 0) throw new ProviderError('serpapi', `${step}: safety stop, this check already used its ${env.__budget.max} requests`, 429);
  if (st.used(per) >= cap) throw new CapReached();
  if (env.__budget) env.__budget.left--;
  st.inc(per, `serpapi ${step} ${qs.departure_id}>${qs.arrival_id} ${qs.outbound_date}/${qs.return_date}`);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 40000);
  const fail = (msg, status, refund = true) => { if (refund) st.dec(per); console.log(`[serpapi] ${step} failed: ${msg}`); return new ProviderError('serpapi', `${step}: ${msg}`, status); };
  try {
    const r = await fetch(`${HOST}?${new URLSearchParams({ ...qs, engine: 'google_flights', api_key: env.SERPAPI_KEY, hl: 'en' })}`, { signal: ctl.signal });
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
    const apiMsg = String(j?.error || text || '').replace(/\s+/g, ' ').replace(env.SERPAPI_KEY || '\u0000', '***').slice(0, 160);
    if (!r.ok) throw fail(`HTTP ${r.status}${r.status === 401 ? ' (key not accepted)' : r.status === 429 ? ' (plan limit reached)' : ''} ${apiMsg}`.trim(), r.status === 429 ? 429 : 502);
    if (j?.error) { const none = /hasn't returned any results|no results/i.test(j.error); const e = fail(apiMsg, 502); e.none = none; throw e; }
    const lim = (l) => (Array.isArray(l) && l.length > 8 ? l.slice(0, 8) : l);
    const keep = { ...j, best_flights: lim(j.best_flights), other_flights: lim(j.other_flights), price_insights: undefined, airports: undefined };
    st.set(rk, keep);
    return j;
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    throw fail(e.name === 'AbortError' ? 'timed out after 40 s' : 'not reachable (' + (e.cause?.code || e.message || 'network') + ')', 502);
  } finally { clearTimeout(t); }
}

const names = (segs) => [...new Set(segs.map((s) => s.airline).filter(Boolean))].join(' + ') || null;
const ts = (x) => (x ? String(x).replace(' ', 'T') + ':00' : null); // "2027-02-06 11:00" -> "2027-02-06T11:00:00" (local airport time)
/** One itinerary or return option -> {from,to,departAt,arriveAt,durationMin,stops,airline} for the leg its flights[] describe. */
export function legOf(it) {
  const segs = asList(it?.flights); if (!segs.length) return null;
  const a = segs[0], z = segs[segs.length - 1];
  return { from: a.departure_airport?.id || null, to: z.arrival_airport?.id || null, departAt: ts(a.departure_airport?.time), arriveAt: ts(z.arrival_airport?.time), durationMin: it.total_duration ?? segs.reduce((n, s) => n + (s.duration || 0), 0), stops: Math.max(0, segs.length - 1), airline: names(segs), flightNumbers: segs.map((s) => s.flight_number).filter(Boolean) };
}
const cheapest = (j) => { const all = [...asList(j?.best_flights), ...asList(j?.other_flights)].filter((i) => Number.isFinite(i?.price)); all.sort((x, y) => x.price - y.price); return { best: all[0] || null, count: all.length }; };

/** Parse the two answers into the common offer shape. out = outbound answer, back = return-flights answer (may be null). */
export function normalise(out, back, depart, ret) {
  const o = cheapest(out).best; if (!o) return { offers: [] };
  const b = back ? cheapest(back).best : null;
  const price = Number.isFinite(b?.price) ? b.price : o.price; // the return answer carries the round-trip price of the chosen pair
  return { offers: [{ depart, return: ret, price, priceText: null, out: legOf(o), back: b ? legOf(b) : null, tags: [], returnLoaded: !!b }] };
}

export default {
  id: 'serpapi', kind: 'flights_live', requires: ['SERPAPI_KEY', '__store'],
  /** result.state: ok | none | capped | unknown_airport */
  async run(env0, p) {
    const env = { ...env0, __budget: { left: 2, max: 2 } };
    const st = env.__store, per = monthKey(), cap = capOf(env);
    const quota = () => ({ used: st.used(per), cap, label: 'this month' });
    const origin = String(p.origin || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    const dest = CITY[String(p.destination || 'tokyo').toLowerCase()] || String(p.destination || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    const depart = String(p.depart || ''), ret = String(p.return || '');
    if (origin.length !== 3 || dest.length !== 3 || !/^\d{4}-\d{2}-\d{2}$/.test(depart) || !/^\d{4}-\d{2}-\d{2}$/.test(ret)) return { provider: 'serpapi', state: 'unknown_airport', offers: [], notes: ['bad_params'], quota: quota() };
    const cabinName = String(p.cabin || 'economy').toLowerCase(), travel_class = CLASS[cabinName] || 1;
    const adults = Math.max(1, Math.min(9, Number(p.adults) || 1)), currency = String(p.currency || 'USD').toUpperCase().slice(0, 3);
    const dep = airportsFor(origin), arr = airportsFor(dest);
    const sk = `serpsearch2:${dep}:${arr}:${depart}:${ret}:${travel_class}:${adults}:${currency}`;
    const base = { provider: 'serpapi', source: 'Google Flights', origin, destination: dest, adults, cabin: cabinName, currency, places: { from: origin, to: dest }, airports: { from: dep, to: arr } };
    const cached = st.get(sk);
    if (cached) { const age = Date.now() - Date.parse(cached.at), ttl = cached.value.state === 'none' ? 3600 * 1000 : DAY; if (age < ttl) return { ...base, ...cached.value, fromCache: true, cachedAt: cached.at, quota: quota() }; }
    const q = { departure_id: dep, arrival_id: arr, outbound_date: depart, return_date: ret, type: 1, travel_class, adults, currency };
    try {
      let out; try { out = await call(env, q, 'search'); } catch (e) { if (e.none) { const r = { state: 'none', offers: [], notes: ['Google Flights found no flights for these dates and travellers.'], checked_at: new Date().toISOString() }; st.set(sk, r); return { ...base, ...r, quota: quota() }; } throw e; }
      st.set('raw:serp:lastsearch', { keys: Object.keys(out || {}), best: asList(out?.best_flights).length, other: asList(out?.other_flights).length, first: asList(out?.best_flights)[0] || asList(out?.other_flights)[0] || null });
      const pick = cheapest(out).best;
      if (!pick) { const r = { state: 'none', offers: [], notes: ['Google Flights returned no usable flights.'], checked_at: new Date().toISOString() }; st.set(sk, r); return { ...base, ...r, quota: quota() }; }
      let back = null, backNote = null;
      if (pick.departure_token) {
        try { back = await call(env, { ...q, departure_token: pick.departure_token }, 'return flights'); st.set('raw:serp:lastreturn', { keys: Object.keys(back || {}), first: asList(back?.best_flights)[0] || asList(back?.other_flights)[0] || null }); }
        catch (e) { if (e instanceof CapReached) backNote = 'The monthly search cap was reached before the return flight details could be loaded.'; else backNote = 'Return flight details could not be loaded (' + e.message + ').'; }
      }
      const n = normalise(out, back, depart, ret);
      const notes = ['Live prices and times from Google Flights (via SerpApi). Aviasales can show different prices: it uses other sources and updates at other times. The exact price is confirmed on the booking site at payment.'];
      if (backNote) notes.push(backNote);
      const res = { state: 'ok', offers: n.offers, incomplete: false, passengers: adults, priceIs: 'unknown', notes, checked_at: new Date().toISOString() };
      if (!backNote) st.set(sk, res); // never cache a result with missing return details
      return { ...base, ...res, quota: quota() };
    } catch (e) {
      if (e instanceof CapReached) return { ...base, state: 'capped', capped: true, offers: [], notes: [`The monthly limit of live checks is reached (${cap} of ${cap}). Showing the cached Aviasales fares instead.`], quota: quota() };
      throw e;
    }
  },
};

/** For the test script: ONE search, no return-flights call. Returns the raw answer. */
export async function searchOnce(env, { origin, dest, depart, ret, adults = 1, travel_class = 1, currency = 'USD' }) {
  const e = { ...env, __budget: { left: 1, max: 1 } };
  return call(e, { departure_id: origin, arrival_id: dest, outbound_date: depart, return_date: ret, type: 1, travel_class, adults, currency }, 'search');
}
