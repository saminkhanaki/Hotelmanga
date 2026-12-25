#!/usr/bin/env node
// Builds the attachments for the Gemini jobs (docs/gemini/inputs) from the CURRENT data/index.json.
// Run it again whenever hotels, places or events change (the attachments and the checker's reference must match the repo).
//
//   node scripts/gemini-inputs.mjs [--out docs/gemini/inputs]
//
// Writes:
//   anime-ids.csv, clusters.csv                 reference lists
//   venue/<cluster>.csv   job 2: the cluster centre and our hotels near it (planner hotels only, nearest first)
//   ticket/known-ids.csv  job 3 and job 6: every event and place id we already have
//   reference.json        read by tools/check_gemini_output.py (clusters, hotels, anime, events, places)
// No dependencies (Node 18+).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const out = path.resolve(root, args.includes('--out') ? args[args.indexOf('--out') + 1] : 'docs/gemini/inputs');
const index = JSON.parse(fs.readFileSync(path.join(root, 'data/index.json'), 'utf8'));

const MAX_HOTELS = 12;       // hotels listed per cluster
const MAX_ROAD_KM = 2.5;     // only hotels this close (road-equivalent km to the cluster centre) are offered as "nearest"
const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const line = (a) => a.map(q).join(',') + '\n';
const write = (rel, text) => { const f = path.join(out, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

const hotelById = new Map(index.hotels.map((h) => [h.id, h]));
// the hotels the planner can use: the 51 unrated hotels are hidden from the planner (planner_eligible=false) and are not offered here
const eligible = (h) => h && h.planner_eligible !== false;

write('anime-ids.csv', line(['anime_id', 'title']) + index.anime.map((a) => line([a.id, a.title_en])).join(''));
write('clusters.csv', line(['cluster_id', 'name', 'area', 'wave', 'centre_lat', 'centre_lng']) + index.clusters.map((c) => line([c.id, c.name, c.area, c.wave, c.centre.lat, c.centre.lng])).join(''));

fs.rmSync(path.join(out, 'venue'), { recursive: true, force: true });
for (const c of index.clusters) {
  const near = (c.home_hotels || []).filter((x) => x.distance_km <= MAX_ROAD_KM && eligible(hotelById.get(x.hotel_id)))
    .sort((a, b) => a.distance_km - b.distance_km).slice(0, MAX_HOTELS);
  let t = line(['# CLUSTER', 'cluster_id', 'name', 'area', 'wave', 'centre_lat', 'centre_lng']) + line(['#', c.id, c.name, c.area, c.wave, c.centre.lat, c.centre.lng]);
  t += line(['# HOTELS OF OUR BANK NEAR THIS CLUSTER (use these ids in nearest_hotel_ids)', 'hotel_id', 'name_en', 'lat', 'lng', 'km_from_centre']);
  if (near.length) for (const x of near) { const h = hotelById.get(x.hotel_id); t += line(['#', h.id, h.name_en, h.lat, h.lng, x.distance_km]); }
  else t += line(['# (no hotel of our bank is listed for this cluster: leave nearest_hotel_ids and walk_min_from_hotel empty and keep the places inside the cluster area)']);
  write(`venue/${c.id}.csv`, t);
}

const known = [line(['target_type', 'target_id', 'name', 'city_or_area', 'start', 'end'])];
for (const e of [...index.events].sort((a, b) => a.id.localeCompare(b.id))) known.push(line(['event', e.id, e.name, e.city, e.start ?? '', e.end ?? '']));
for (const l of [...index.locations].sort((a, b) => a.id.localeCompare(b.id))) known.push(line(['location', l.id, l.name_en, l.city, '', '']));
write('ticket/known-ids.csv', known.join(''));

const ref = {
  note: 'Built by scripts/gemini-inputs.mjs from data/index.json. Do not edit by hand.',
  built_from: index.generated_on,
  clusters: Object.fromEntries(index.clusters.map((c) => [c.id, { name: c.name, area: c.area, wave: c.wave, lat: c.centre.lat, lng: c.centre.lng }])),
  hotels: Object.fromEntries(index.hotels.map((h) => [h.id, { lat: h.lat, lng: h.lng, planner: eligible(h) }])),
  anime: index.anime.map((a) => a.id),
  events: index.events.map((e) => e.id),
  locations: index.locations.map((l) => l.id),
};
write('reference.json', JSON.stringify(ref) + '\n');
console.log(`inputs written to ${path.relative(process.cwd(), out) || '.'}: ${index.clusters.length} venue files, ${known.length - 1} known ids, ${index.hotels.length} hotels in reference.json`);
