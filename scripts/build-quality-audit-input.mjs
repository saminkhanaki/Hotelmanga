#!/usr/bin/env node
// Builds the input for the quality_class photo audit from data/hotels (the source of truth, not index.json).
//   node scripts/build-quality-audit-input.mjs [--out docs/quality-audit] [--batch-size 25] [--only-missing]
// Writes quality-audit-input.csv (every planner-eligible hotel) and batches/batch-NN.csv (the same rows, split for a chat window).
// It never fills quality_class. Photo links are only filled when the hotel record already has them (it has none today); the auditor opens agoda_url.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : dflt; };
const outDir = path.resolve(root, arg('--out', 'docs/quality-audit'));
const batchSize = Number(arg('--batch-size', 25));
const onlyMissing = process.argv.includes('--only-missing');

export const INPUT_COLUMNS = ['hotel_id', 'name_en', 'name_jp', 'prefecture', 'city', 'agoda_url', 'agoda_hotel_id', 'maps_search_url', 'official_or_other_url', 'photo_url_1', 'photo_url_2', 'photo_url_3', 'photo_url_4', 'photo_url_5', 'guest_score', 'guest_reviews', 'categories'];
const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const line = (arr) => arr.map(cell).join(',');

const dir = path.join(root, 'data/hotels');
const rows = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
  const h = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  if (h.planner_eligible === false) continue; // hidden from the planner: not audited
  if (onlyMissing && h.quality_class) continue;
  const b = h.booking || {};
  const agoda = b.agoda_url || (h.agoda_hotel_id ? `https://www.agoda.com/partners/partnersearch.aspx?hid=${h.agoda_hotel_id}` : '');
  const other = (h.sources || []).map((s) => s.url).find((u) => u && !/agoda\.com|google\.[a-z.]+\/maps|openstreetmap\.org|trip\.com|booking\.com/.test(u)) || '';
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([h.name_en, h.city, 'Japan'].filter(Boolean).join(' '))}`;
  const photos = (Array.isArray(h.own_photos) ? h.own_photos : []).map((p) => (typeof p === 'string' ? p : p?.url)).filter((u) => /^https?:\/\//.test(u || '')).slice(0, 5);
  const g = h.guest_rating || {};
  rows.push([h.id, h.name_en, h.name_jp || '', h.prefecture || '', h.city || '', agoda, h.agoda_hotel_id || '', maps, other, ...Array.from({ length: 5 }, (_, i) => photos[i] || ''), g.score ?? '', g.reviews ?? '', (h.categories || []).join('|')]);
}

fs.mkdirSync(path.join(outDir, 'batches'), { recursive: true });
for (const f of fs.readdirSync(path.join(outDir, 'batches'))) if (/^batch-\d+\.csv$/.test(f)) fs.rmSync(path.join(outDir, 'batches', f));
const header = line(INPUT_COLUMNS);
fs.writeFileSync(path.join(outDir, 'quality-audit-input.csv'), `${header}\n${rows.map(line).join('\n')}\n`);
let n = 0;
for (let i = 0; i < rows.length; i += batchSize) {
  n++;
  fs.writeFileSync(path.join(outDir, 'batches', `batch-${String(n).padStart(2, '0')}.csv`), `${header}\n${rows.slice(i, i + batchSize).map(line).join('\n')}\n`);
}
console.log(`${rows.length} planner-eligible hotels${onlyMissing ? ' without quality_class' : ''} -> ${path.relative(root, outDir)}/quality-audit-input.csv and ${n} batch file(s) of up to ${batchSize}`);
console.log(`without an Agoda link: ${rows.filter((r) => !r[5]).length}; with photo links: ${rows.filter((r) => r[9]).length}`);
