// Live data for the plan writer: real Agoda prices for the hotels the pack would show, and the trip window from a live flight offer.
// Used by /api/plan/build and the real-run script. Keys stay on the server; nothing here stores Agoda data.
import { buildDataPack } from '../../../planner/src/index.ts';
import agoda from './providers/agoda.js';

const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const nightsOf = (a, b) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000);

/** Trip window from one live offer (live-common shape: out.arriveAt, back.departAt, airports). Without times the caller's fallback window is used. */
export function windowFromLiveOffer(offer, fallback = {}) {
  const arrive = offer?.out?.arriveAt?.slice(0, 16), depart = offer?.back?.departAt?.slice(0, 16);
  if (!arrive || !depart) return { ...fallback, assumed_time: true };
  const nights = nightsOf(arrive, depart);
  return { day1_mode: 'normal', last_day_mode: 'normal', short_stay: false, ...fallback, arrive_at: arrive, depart_at: depart, nights,
    arrival_airport: offer.out.to === 'NRT' ? 'NRT' : 'HND', departure_airport: offer.back.from === 'NRT' ? 'NRT' : 'HND', assumed_time: false };
}

/**
 * Live prices (JPY per night) for the hotels the pack would show. Unknown hotels get a placeholder so the pack surfaces its top ones,
 * those are priced for real, repeat (max `rounds`). Sold-out hotels get null: the pack never offers them.
 * Returns { live, stats }. Without an Agoda key it returns live = null (the pack then says live_hotel_prices is missing).
 */
export async function priceHotels(env, idx, matrix, brief, window, { rounds = 4, stayNights = 3, agodaProvider = agoda } = {}) {
  if (!env.AGODA_API_KEY) return { live: null, stats: { calls: 0, priced: 0, sold_out: 0, unknown: 0 } };
  const live = {}, known = new Set(); const stats = { calls: 0, priced: 0, sold_out: 0, unknown: 0 };
  const checkin = window.arrive_at.slice(0, 10);
  for (let round = 0; round < rounds; round++) {
    const placeholder = Object.fromEntries(idx.hotels.map((h) => [h.id, known.has(h.id) ? live[h.id] : 15000]));
    const dry = buildDataPack({ idx, matrix, brief, window, live: placeholder });
    const ids = [...new Set(dry.regions.flatMap((r) => Object.values(r.hotels).flat().map((h) => h.id)))].filter((id) => !known.has(id));
    if (!ids.length) break;
    const hs = ids.map((id) => idx.hotels.find((h) => h.id === id)).filter(Boolean);
    for (const h of hs) known.add(h.id);
    const adults = Math.max(1, (brief.travellers.men || 0) + (brief.travellers.women || 0));
    for (let i = 0; i < hs.length; i += 12) {
      const chunk = hs.slice(i, i + 12).filter((h) => h.agoda_hotel_id); // the id route is the only one that reliably says "sold out"
      if (!chunk.length) continue;
      stats.calls++;
      try {
        const r = await agodaProvider.run(env, { hotels: chunk, checkin, checkout: addDays(checkin, stayNights), adults, children: brief.travellers.child_ages.length, currency: 'JPY' });
        for (const [id, v] of Object.entries(r.prices)) { if (v.available && v.per_night) { live[id] = Math.round(v.per_night); stats.priced++; } else { live[id] = null; stats.sold_out++; } }
      } catch (e) { console.log('[live-pack] agoda call failed:', String(e.message || e).slice(0, 120)); }
    }
    for (const h of hs) if (live[h.id] === undefined) { live[h.id] = null; stats.unknown++; }
  }
  return { live, stats };
}
