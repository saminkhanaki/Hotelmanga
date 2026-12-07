// Travelpayouts / Aviasales Data API (cached fares). Prices are approximate by nature: always shown as "about".
import { fetchJson, memo } from '../util.js';

const BASE = 'https://api.travelpayouts.com/aviasales/v3/prices_for_dates';
const CITY_CODE = { tokyo: 'TYO', osaka: 'OSA' }; // city codes cover all airports of the city

const addDays = (iso, d) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
const diffDays = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

export default {
  id: 'travelpayouts', kind: 'flights', requires: ['TRAVELPAYOUTS_TOKEN'],
  /** params: {origin:'IST', destination:'tokyo'|'osaka'|IATA, depart:'YYYY-MM-DD', nights, adults, currency} */
  async run(env, p) {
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
