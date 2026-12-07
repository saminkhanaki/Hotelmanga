// Tripadvisor Terra API: name and rating of a place near a point (no opening hours at launch).
// Terms: do NOT send this data to the AI, and do not store it (only the location_id may be kept). Shown to the visitor only.
import { fetchJson, memo, nameScore } from '../util.js';

const BASE = 'https://terra.tripadvisor.com/api';
const find = (o, re, d = 0) => { if (!o || typeof o !== 'object' || d > 5) return undefined; for (const [k, v] of Object.entries(o)) { if (re.test(k) && v != null && typeof v !== 'object') return v; const r = find(v, re, d + 1); if (r !== undefined) return r; } return undefined; };

export default {
  id: 'tripadvisor', kind: 'place_info', requires: ['TRIPADVISOR_API_KEY'],
  /** params: {places:[{id,name,lat,lng}]} (max 8 per call) */
  async run(env, p) {
    const out = {};
    for (const pl of (p.places || []).slice(0, 8)) {
      const j = await memo(`ta:${pl.id}`, 30 * 60 * 1000, () => fetchJson('tripadvisor', `${BASE}/catalog/locations/nearby?lat=${pl.lat}&lon=${pl.lng}&radius=1&unit=KM&category=ATTRACTION&size=15&sort=distance`, { headers: { 'X-API-Key': env.TRIPADVISOR_API_KEY, Accept: 'application/json' } }).catch(() => null));
      const list = j?.data ?? [];
      const best = list.map((x) => ({ x, s: nameScore(pl.name, find(x, /^(name|title)$/i) ?? JSON.stringify(x).slice(0, 200)) })).sort((a, b) => b.s - a.s)[0];
      if (best && best.s >= 0.5) {
        const x = best.x;
        out[pl.id] = { name: find(x, /^name$/i) ?? null, rating: Number(find(x, /rating/i)) || null, reviews: Number(find(x, /(num_reviews|review_count|reviews)/i)) || null, location_id: find(x, /^(location_id|id)$/i) ?? null };
      }
    }
    return { provider: 'tripadvisor', places: out, checked_at: new Date().toISOString() };
  },
};
