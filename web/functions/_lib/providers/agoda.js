// Agoda Affiliate Lite API (lt_v1). Live hotel prices ONLY for hotels that are already in our bank.
// Agoda data is not stored (memory cache of a few minutes only) and never decides which hotels we offer.
// The Lite API has no hotel lookup by name, so we search the city and keep only results that match a bank hotel.
// When a hotel record has `agoda_hotel_id`, we ask for that id directly (more reliable; the Part 2-m8 hand-picked hotels will carry it).
import { fetchJson, memo, nameScore } from '../util.js';

const CITY = { Tokyo: 5085, Kyoto: 1784, Osaka: 9590 }; // verified by the key test of 2026-12-06 (Osaka, Kyoto, Tokyo returned hotels)
const ENDPOINT = 'https://affiliateapi7643.agoda.com/affiliateservice/lt_v1';

async function search(env, criteriaExtra, p) {
  const body = { criteria: { ...criteriaExtra, checkInDate: p.checkin, checkOutDate: p.checkout, additional: { currency: p.currency || 'USD', language: 'en-us', maxResult: 30, sortBy: 'Recommended', occupancy: { numberOfAdult: p.adults || 2, numberOfChildren: p.children || 0 } } } };
  const key = 'agoda:' + JSON.stringify(body);
  return memo(key, 5 * 60 * 1000, async () => {
    const j = await fetchJson('agoda', ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept-Encoding': 'gzip,deflate', Authorization: env.AGODA_API_KEY }, body: JSON.stringify(body) });
    return j?.results ?? [];
  });
}

export default {
  id: 'agoda', kind: 'hotel_price', requires: ['AGODA_API_KEY'],
  /** params: {hotels:[{id,name,prefecture,agoda_hotel_id?}], checkin, checkout, adults, children, currency} */
  async run(env, p) {
    const hotels = (p.hotels || []).slice(0, 12);
    const out = {}; const notes = [];
    const byId = hotels.filter((h) => h.agoda_hotel_id);
    if (byId.length) {
      const res = await search(env, { hotelId: byId.map((h) => Number(h.agoda_hotel_id)) }, p);
      for (const h of byId) { const r = res.find((x) => String(x.hotelId) === String(h.agoda_hotel_id)); if (r) out[h.id] = shape(r); }
    }
    const byCity = {};
    for (const h of hotels) if (!out[h.id] && CITY[h.prefecture]) (byCity[CITY[h.prefecture]] ??= []).push(h);
    for (const [cityId, list] of Object.entries(byCity)) {
      const res = await search(env, { cityId: Number(cityId) }, p);
      for (const h of list) {
        const best = res.map((r) => ({ r, s: nameScore(h.name, r.hotelName) })).sort((a, b) => b.s - a.s)[0];
        if (best && best.s >= 0.8) out[h.id] = shape(best.r);
      }
    }
    const missing = hotels.filter((h) => !out[h.id]).length;
    if (missing) notes.push(`${missing} of ${hotels.length} hotels had no live Agoda price (not in the first results for the city, or no price listing for the dates).`);
    return { provider: 'agoda', prices: out, notes, checked_at: new Date().toISOString() };
  },
};
function shape(r) {
  return { per_night: Number(r.dailyRate) || null, currency: r.currency || 'USD', crossed_out: r.crossedOutRate || null, discount_pct: r.discountPercentage || null, free_cancellation: !!r.freeCancellation, review_score: r.reviewScore ?? null, link: r.landingURL || null };
}
