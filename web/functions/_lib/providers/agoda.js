// Agoda Affiliate Lite API (lt_v1). Live hotel prices ONLY for hotels that are already in our bank.
// Agoda data is not stored (memory cache of a few minutes only) and never decides which hotels we offer.
// The Lite API has no hotel lookup by name, so we search the city and keep only results that match a bank hotel.
// When a hotel record has `agoda_hotel_id`, we ask for that id directly (more reliable; the Part 2-m8 hand-picked hotels will carry it).
import { fetchJson, memo, nameScore } from '../util.js';

const CITY = { Tokyo: 5085, Kyoto: 1784, Osaka: 9590 }; // verified by the key test of 2026-12-06 (Osaka, Kyoto, Tokyo returned hotels)
const ENDPOINT = 'https://affiliateapi7643.agoda.com/affiliateservice/lt_v1';

async function search(env, criteriaExtra, p) {
  const body = { criteria: { ...criteriaExtra, checkInDate: p.checkin, checkOutDate: p.checkout, additional: { currency: p.currency || 'USD', language: 'en-us', maxResult: 30, sortBy: 'Recommended', ...(p.extra || {}), occupancy: { numberOfAdult: p.adults || 2, numberOfChildren: p.children || 0 } } } };
  const key = 'agoda:' + JSON.stringify(body);
  if (criteriaExtra.hotelId) { delete body.criteria.additional.maxResult; delete body.criteria.additional.sortBy; }
  return memo(key, 5 * 60 * 1000, async () => {
    let j;
    try { j = await fetchJson('agoda', ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept-Encoding': 'gzip,deflate', Authorization: env.AGODA_API_KEY }, body: JSON.stringify(body) }); }
    catch (e) { if (/answered (400|404)\b/.test(String(e.message))) return []; throw e; } // "No search result" (error 911) can come as a 4xx
    return j?.results ?? []; // a 204 or an error id 911 body means: nothing available
  });
}

// Availability rules (Agoda Lite API v2.0): a hotel-id search returns ONLY hotels that can be booked for the dates, so a known id with no result = sold out.
// City search returns at most 30 hotels per query, so the city is read in price slices (each slice up to 30 hotels) and bank hotels are matched by name.
// Ids learned this way are remembered (per server instance) so the next search can use the exact hotel-id route.
const BANDS = [[0, 35], [35, 50], [50, 65], [65, 80], [80, 100], [100, 130], [130, 170], [170, 250], [250, 500], [500, 5000]];
const learned = new Map(); // bank hotel id -> Agoda hotel id

async function citySlices(env, cityId, p) {
  const all = await Promise.all(BANDS.map(([lo, hi]) => search(env, { cityId }, { ...p, extra: { dailyRate: { minimum: lo, maximum: hi } } }).catch(() => [])));
  const seen = new Map(); for (const r of all.flat()) if (r && !seen.has(r.hotelId)) seen.set(r.hotelId, r);
  return [...seen.values()];
}

export default {
  id: 'agoda', kind: 'hotel_price', requires: ['AGODA_API_KEY'],
  /** params: {hotels:[{id,name,prefecture,agoda_hotel_id?}], checkin, checkout, adults, children, currency}
   *  result per hotel id: {available:true, per_night, link, ...} | {available:false} (sold out for these dates, id known) | missing (availability unknown) */
  async run(env, p) {
    const hotels = (p.hotels || []).slice(0, 12);
    const out = {}; const notes = [];
    const idOf = (h) => h.agoda_hotel_id || learned.get(h.id) || null;
    const byId = hotels.filter(idOf);
    if (byId.length) try {
      const res = await search(env, { hotelId: byId.map((h) => Number(idOf(h))) }, p);
      for (const h of byId) { const r = res.find((x) => String(x.hotelId) === String(idOf(h))); out[h.id] = r ? { available: true, ...shape(r) } : { available: false }; }
    } catch { /* the id route failed: leave these as unknown instead of calling them sold out */ }
    const byCity = {};
    for (const h of hotels) if (!out[h.id] && CITY[h.prefecture]) (byCity[CITY[h.prefecture]] ??= []).push(h);
    for (const [cityId, list] of Object.entries(byCity)) {
      const res = await citySlices(env, Number(cityId), p);
      for (const h of list) {
        const best = res.map((r) => ({ r, s: nameScore(h.name, r.hotelName) })).sort((a, b) => b.s - a.s)[0];
        if (best && best.s >= 0.8) { out[h.id] = { available: true, ...shape(best.r) }; if (best.r.hotelId) learned.set(h.id, best.r.hotelId); }
      }
    }
    const soldOut = hotels.filter((h) => out[h.id] && out[h.id].available === false).length;
    const unknown = hotels.filter((h) => !out[h.id]).length;
    if (soldOut) notes.push(`${soldOut} hotel(s) are sold out for these dates.`);
    if (unknown) notes.push(`${unknown} of ${hotels.length} hotels: availability not confirmed (not found in the Agoda results for the dates).`);
    return { provider: 'agoda', prices: out, notes, checked_at: new Date().toISOString() };
  },
};
function shape(r) {
  return { per_night: Number(r.dailyRate) || null, currency: r.currency || 'USD', crossed_out: r.crossedOutRate || null, discount_pct: r.discountPercentage || null, free_cancellation: !!r.freeCancellation, review_score: r.reviewScore ?? null, link: r.landingURL || null };
}
