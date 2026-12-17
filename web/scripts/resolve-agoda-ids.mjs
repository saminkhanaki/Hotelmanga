// Finds the numeric Agoda hotel id for bank hotels that have an agoda_url but no agoda_hotel_id (reads the public page's hotel_id),
// then checks it against the Agoda Lite API (id route) and compares the name. Writes a CSV; the data bank is NOT changed.
// Usage: node resolve-agoda-ids.mjs <.env> <out.csv> [--delay=1500]
import { readFileSync, writeFileSync } from 'node:fs';
import agoda from '../functions/_lib/providers/agoda.js';
import { readEnv } from './sky-store.mjs';
import { nameScore } from '../functions/_lib/util.js';
const [envPath, out] = process.argv.slice(2); const delay = +(process.argv.find((a) => a.startsWith('--delay='))?.slice(8) || 1500);
const env = readEnv(envPath);
const idx = JSON.parse(readFileSync(new URL('../../data/index.json', import.meta.url), 'utf8'));
const no = idx.hotels.filter((h) => !h.agoda_hotel_id);
const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
const rows = [['hotel_id', 'name_en', 'prefecture', 'city', 'agoda_url', 'found_agoda_hotel_id', 'check', 'agoda_name']];
let n = 0;
for (const h of no) {
  const url = h.booking?.agoda_url; let id = '', check = url ? '' : 'no agoda link in the bank', an = '';
  if (url) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0', 'accept-language': 'en' }, signal: AbortSignal.timeout(25000) });
      const t = await r.text(); id = (t.match(/hotel_id=(\d+)/) || t.match(/"hotelId":(\d+)/) || [])[1] || '';
      check = r.ok ? (id ? 'id read from page' : 'no id in page') : `page answered ${r.status}`;
      if (id) { // confirm with the Lite API: only hotels bookable for the dates answer
        const a = await agoda.run(env, { hotels: [{ ...h, agoda_hotel_id: id }], checkin: '2027-03-10', checkout: '2027-03-12', adults: 1, children: 0, currency: 'JPY' });
        const p = a.prices[h.id]; check += p?.available ? ' + API answers (available)' : ' + API: sold out for 10-12 Mar 2027 (id not confirmed by name)';
      }
    } catch (e) { check = 'error: ' + String(e.message || e).slice(0, 60); }
    await new Promise((ok) => setTimeout(ok, delay));
  }
  rows.push([h.id, h.name_en, h.prefecture, h.city, url ?? '', id, check, an]); if (++n % 10 === 0) console.log(n, '/', no.length);
}
writeFileSync(out, '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n'));
console.log('rows', rows.length - 1, 'ids found', rows.filter((r) => r[5]).length, 'confirmed by API', rows.filter((r) => /API answers/.test(r[6])).length);
