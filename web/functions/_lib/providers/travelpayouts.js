// Travelpayouts / Aviasales Data API (cached fares). Prices are approximate by nature: always shown as "about".
import { fetchJson, memo } from '../util.js';

const BASE = 'https://api.travelpayouts.com/aviasales/v3/prices_for_dates';
const CITY_CODE = { tokyo: 'TYO', osaka: 'OSA' }; // city codes cover all airports of the city

const addDays = (iso, d) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
const diffDays = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

const ddmm = (iso) => iso.slice(8, 10) + iso.slice(5, 7);
const withMarker = (url, env) => url + (env.TRAVELPAYOUTS_MARKER ? (url.includes('?') ? '&' : '?') + 'marker=' + encodeURIComponent(env.TRAVELPAYOUTS_MARKER) : '');

/** Priced list for exact date pairs: params {origin, pairs:[{depart,return,destination}], adults, currency}. One entry per pair, price null when the cache has none. */
async function runPairs(env, p) {
  const origin = String(p.origin || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  if (origin.length !== 3) return { provider: 'travelpayouts', offers: [], notes: ['no_origin'] };
  const cur = (p.currency || 'usd').toLowerCase(); const adults = Math.max(1, Math.min(9, Number(p.adults) || 1));
  const pairs = (p.pairs || []).slice(0, 30).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.depart) && /^\d{4}-\d{2}-\d{2}$/.test(x.return));
  const offers = await Promise.all(pairs.map(async (x) => {
    const dest = CITY_CODE[String(x.destination || 'tokyo').toLowerCase()] || String(x.destination).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    const search = withMarker(`https://www.aviasales.com/search/${origin}${ddmm(x.depart)}${dest}${ddmm(x.return)}${adults}`, env); // always works, even without a cached fare
    const j = await memo(`tpp:${origin}:${dest}:${x.depart}:${x.return}:${cur}`, 10 * 60 * 1000, () => fetchJson('travelpayouts', `${BASE}?origin=${origin}&destination=${dest}&departure_at=${x.depart}&return_at=${x.return}&currency=${cur}&sorting=price&limit=1&one_way=false&token=${encodeURIComponent(env.TRAVELPAYOUTS_TOKEN)}`).catch(() => null));
    const o = j?.data?.[0];
    return { depart: x.depart, return: x.return, destination: x.destination, price: o && Number.isFinite(o.price) ? o.price : null, currency: cur.toUpperCase(), airline: o?.airline || null, transfers: o?.transfers ?? null, link: search, links: [{ platform: 'Aviasales', url: search }] };
  }));
  return { provider: 'travelpayouts', origin, offers, notes: ['Cached fares, about this price. The exact price and conditions are shown on the booking site at payment.'], checked_at: new Date().toISOString() };
}


const monthsBetween = (from, to) => { const out = []; let y = +from.slice(0, 4), m = +from.slice(5, 7); const ey = +to.slice(0, 4), em = +to.slice(5, 7); while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } } return out.slice(0, 4); };
const dayOf = (x) => String(x || '').slice(0, 10);

/** Cheapest cached fares for a whole start window. params {origin, window:{from,to,min_days,max_days}, destinations:[...], adults, currency}
 *  Uses grouped_prices (cheapest per departure day, trip length range) and falls back to prices_for_dates by month. Cached Aviasales searches only:
 *  prices come from searches users made in the last ~48 h, so some dates have no price. */
async function runWindow(env, p) {
  const origin = String(p.origin || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  const w = p.window || {};
  if (origin.length !== 3 || !/^\d{4}-\d{2}-\d{2}$/.test(w.from) || !/^\d{4}-\d{2}-\d{2}$/.test(w.to)) return { provider: 'travelpayouts', offers: [], notes: ['bad_params'] };
  const cur = (p.currency || 'usd').toLowerCase(); const adults = Math.max(1, Math.min(9, Number(p.adults) || 1));
  const dmin = Math.max(2, Math.min(30, Number(w.min_days) || 7)), dmax = Math.max(dmin, Math.min(30, Number(w.max_days) || dmin));
  const months = monthsBetween(w.from, w.to); const stats = { calls: 0, grouped: 0, fallback: 0 };
  const perDest = await Promise.all((p.destinations || []).slice(0, 3).map(async (d) => {
    const dest = CITY_CODE[String(d).toLowerCase()] || String(d).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    const tickets = [];
    const get = (path, qs) => memo(`tpw:${path}:${origin}:${dest}:${qs}`, 30 * 60 * 1000, () => fetchJson('travelpayouts', `https://api.travelpayouts.com/aviasales/v3/${path}?origin=${origin}&destination=${dest}&currency=${cur}&${qs}&token=${encodeURIComponent(env.TRAVELPAYOUTS_TOKEN)}`).catch(() => null));
    for (const m of months) {
      stats.calls++;
      const g = await get('grouped_prices', `group_by=departure_at&departure_at=${m}&min_trip_duration=${dmin}&max_trip_duration=${dmax}`);
      const rows = g?.data ? Object.values(g.data) : [];
      if (rows.length) { stats.grouped += rows.length; tickets.push(...rows); continue; }
      stats.calls++;
      const f = await get('prices_for_dates', `departure_at=${m}&one_way=false&sorting=price&limit=100`);
      const fr = (f?.data ?? []).filter((o) => o.return_at); stats.fallback += fr.length; tickets.push(...fr);
    }
    return tickets.map((o) => ({ o, destination: d, dest }));
  }));
  const seen = new Set(); const offers = [];
  for (const { o, destination, dest } of perDest.flat()) {
    const dep = dayOf(o.departure_at), ret = dayOf(o.return_at); if (!dep || !ret || !Number.isFinite(o.price)) continue;
    const days = diffDays(dep, ret);
    if (dep < w.from || dep > w.to || days < dmin || days > dmax) continue;
    const k = `${dest}|${dep}|${ret}`; if (seen.has(k)) continue; seen.add(k);
    const search = withMarker(`https://www.aviasales.com/search/${origin}${ddmm(dep)}${dest}${ddmm(ret)}${adults}`, env);
    offers.push({ destination, depart: dep, return: ret, days, price: o.price, currency: cur.toUpperCase(), airline: o.airline || null, transfers: o.transfers ?? null, link: search, links: [{ platform: 'Aviasales', url: search }] });
  }
  offers.sort((a, b) => a.price - b.price);
  return { provider: 'travelpayouts', origin, offers: offers.slice(0, 40), notes: ['Cached fares from recent Aviasales searches: about this price, not a live quote. The exact price and conditions are shown on the booking site at payment.'], coverage: { months, ...stats, usable: offers.length }, checked_at: new Date().toISOString() };
}

export default {
  id: 'travelpayouts', kind: 'flights', requires: ['TRAVELPAYOUTS_TOKEN'],
  /** params: {origin:'IST', destination:'tokyo'|'osaka'|IATA, depart:'YYYY-MM-DD', nights, adults, currency} */
  async run(env, p) {
    if (p.window) return runWindow(env, p);
    if (Array.isArray(p.pairs)) return runPairs(env, p);
    const origin = String(p.origin || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    if (origin.length !== 3) return { provider: 'travelpayouts', offers: [], notes: ['Type your departure airport or city code (for example IST, DXB, LON).'] };
    const dest = CITY_CODE[String(p.destination || 'tokyo').toLowerCase()] || String(p.destination).toUpperCase().slice(0, 3);
    const nights = Math.max(2, Math.min(30, Number(p.nights) || 7));
    // try the exact pair and a few shifted pairs (+-2 days start, +-2 days length), keep the 5 cheapest distinct offers
    const pairs = [];
    for (const s of [0, -2, -1, 1, 2]) for (const l of [0, -2, 2]) pairs.push([addDays(p.depart, s), addDays(p.depart, s + nights + l)]);
    const picked = pairs.slice(0, 7);
    const results = await Promise.all(picked.map(([d, r]) => memo(`tp:${origin}:${dest}:${d}:${r}:${p.currency}`, 10 * 60 * 1000, () => fetchJson('travelpayouts', `${BASE}?origin=${origin}&destination=${dest}&departure_at=${d}&return_at=${r}&currency=${(p.currency || 'usd').toLowerCase()}&sorting=price&limit=3&one_way=false&token=${encodeURIComponent(env.TRAVELPAYOUTS_TOKEN)}`).catch(() => null))));
    const seen = new Set(); const offers = [];
    results.forEach((j, i) => { for (const o of j?.data ?? []) {
      const dep = (o.departure_at || picked[i][0]).slice(0, 10), ret = (o.return_at || picked[i][1]).slice(0, 10);
      const k = `${dep}|${ret}|${o.price}|${o.airline}`; if (seen.has(k)) continue; seen.add(k);
      offers.push({ depart: dep, return: ret, days: diffDays(dep, ret), price: o.price, currency: (p.currency || 'USD').toUpperCase(), airline: o.airline || null, transfers: o.transfers ?? null, return_transfers: o.return_transfers ?? null, duration_min: o.duration_to ?? o.duration ?? null, link: o.link ? `https://www.aviasales.com${o.link}${env.TRAVELPAYOUTS_MARKER ? (o.link.includes('?') ? '&' : '?') + 'marker=' + encodeURIComponent(env.TRAVELPAYOUTS_MARKER) : ''}` : null });
    } });
    offers.sort((a, b) => a.price - b.price);
    return { provider: 'travelpayouts', origin, destination: dest, offers: offers.slice(0, 5), notes: offers.length ? ['Cached fares, about this price. The final price is shown on the booking site.'] : ['No cached fares found for these dates. Try other dates or a nearby airport.'], checked_at: new Date().toISOString() };
  },
};
