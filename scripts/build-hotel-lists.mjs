#!/usr/bin/env node
// Writes docs/hotel-lists/hotels-001-100.csv ... : every hotel on the public site (/stay/ lists all of data/index.json hotels), 100 per file.
//   node scripts/build-hotel-lists.mjs [--out docs/hotel-lists] [--size 100]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : d; };
const out = path.resolve(root, arg('--out', 'docs/hotel-lists'));
const size = Number(arg('--size', 100));
const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const COLS = ['hotel_id', 'name_en', 'name_jp', 'prefecture', 'city', 'neighbourhood', 'agoda_url', 'google_maps_url'];

const index = JSON.parse(fs.readFileSync(path.join(root, 'data/index.json'), 'utf8'));
const rows = index.hotels.map((x) => x.id).sort().map((id) => {
  const h = JSON.parse(fs.readFileSync(path.join(root, 'data/hotels', `${id}.json`), 'utf8'));
  const b = h.booking || {};
  const agoda = b.agoda_url || (h.agoda_hotel_id ? `https://www.agoda.com/partners/partnersearch.aspx?hid=${h.agoda_hotel_id}` : '');
  const q = h.google_place_id ? `&query_place_id=${h.google_place_id}` : '';
  const maps = typeof h.lat === 'number' && typeof h.lng === 'number'
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(h.name_en)}%20${h.lat},${h.lng}${q}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([h.name_en, h.city, 'Japan'].filter(Boolean).join(' '))}${q}`;
  return [h.id, h.name_en, h.name_jp || '', h.prefecture || '', h.city || '', h.neighbourhood || '', agoda, maps];
});

fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (/^hotels-\d+-\d+\.csv$/.test(f)) fs.rmSync(path.join(out, f));
const pad = (n) => String(n).padStart(4, '0');
let files = 0;
for (let i = 0; i < rows.length; i += size) {
  const part = rows.slice(i, i + size);
  fs.writeFileSync(path.join(out, `hotels-${pad(i + 1)}-${pad(i + part.length)}.csv`), `${COLS.join(',')}\n${part.map((r) => r.map(cell).join(',')).join('\n')}\n`);
  files++;
}
const noAgoda = rows.filter((r) => !r[6]).length;
console.log(`${rows.length} hotels, ${files} file(s) of up to ${size}; without Agoda link: ${noAgoda} (all have a Google Maps link)`);
