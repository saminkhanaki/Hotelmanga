#!/usr/bin/env node
// Fills lat, lng and map_url of a Gemini venue CSV from the Google Place IDs (ChIJ...) that Gemini copied.
// Gemini cannot open Google Maps pages, so it leaves map_url empty; the coordinates come from the Places API instead.
//
//   node scripts/venue-places.mjs <venue.csv> [--out <file.csv>]
//
// Needs a Google API key with "Places API (New)" enabled, as GOOGLE_PLACES_API_KEY (or GOOGLE_MAPS_API_KEY / GOOGLE_API_KEY)
// in the environment or in a .env file (./.env or ./data/.env). The key is never printed or written anywhere.
// For each row with a google_place_id and an empty map_url it asks the Places API for the place (field mask: location, displayName),
// writes lat, lng, coord_source=maps-link and map_url=https://www.google.com/maps/search/?api=1&query=LAT,LNG&query_place_id=ID
// and reports rows whose Place ID is unknown or whose official name looks unrelated to name_en / name_jp (WARN, to be looked at).
// Output: <name>.places.csv (default). Then run the checker on that file. No dependencies (Node 18+).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './lib/csv.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const file = args[0];
if (!file || file.startsWith('--')) { console.error('usage: node scripts/venue-places.mjs <venue.csv> [--out file.csv]'); process.exit(2); }
const oi = args.indexOf('--out');
const outFile = oi >= 0 ? args[oi + 1] : file.replace(/\.csv$/i, '') + '.places.csv';
const BASE = process.env.PLACES_BASE_URL || 'https://places.googleapis.com/v1/places/';

function readEnvFiles() {
  const env = {};
  for (const p of [path.join(root, '.env'), path.join(root, 'data', '.env')]) {
    if (!fs.existsSync(p)) continue;
    for (const l of fs.readFileSync(p, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
  }
  return env;
}
const fileEnv = readEnvFiles();
const keyName = ['GOOGLE_PLACES_API_KEY', 'GOOGLE_MAPS_API_KEY', 'GOOGLE_API_KEY'].find((k) => process.env[k] || fileEnv[k]);
const key = keyName ? process.env[keyName] || fileEnv[keyName] : null;
if (keyName) console.log(`using the key named ${keyName}: ${key.length} characters, ends with ...${key.slice(-4)} (the rest is not shown)`);
if (!key) { console.error('No Google key found. Put GOOGLE_PLACES_API_KEY=... in .env (Places API (New) enabled), then run again.'); process.exit(2); }

const csv = parseCsv(fs.readFileSync(file, 'utf8'));
const H = csv.header;
for (const c of ['id', 'google_place_id', 'map_url', 'lat', 'lng', 'coord_source']) if (!H.includes(c)) { console.error(`missing column ${c}`); process.exit(2); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9぀-ヿ一-鿿]+/g, '');
const words = (s) => (s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
const problems = [];
// one-off self-test: tells apart "key/billing problem" from "this Place ID is the problem"
async function selfTest() {
  const out = [];
  for (const [label, url, init] of [
    ['text search', 'https://places.googleapis.com/v1/places:searchText', { method: 'POST', headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.id,places.displayName', 'Content-Type': 'application/json' }, body: JSON.stringify({ textQuery: 'Uji Station', languageCode: 'en' }) }],
    ['Google Maps geocoding (old API)', `https://maps.googleapis.com/maps/api/geocode/json?address=Uji+Station&key=${key}`, {}],
  ]) {
    try { const r = await fetch(url, init); const t = await r.text(); out.push(`self-test ${label}: HTTP ${r.status} ${t.replace(key, '***').replace(/\s+/g, ' ').slice(0, 260)}`); } catch (e) { out.push(`self-test ${label}: ${e.message}`); }
  }
  return out;
}
let selfTestDone = false;
let filled = 0;
for (const r of csv.rows) {
  if (r._ncols !== H.length) { problems.push(`row ${r._row}: ${r._ncols} cells, header has ${H.length} (row kept unchanged)`); continue; }
  if (r.map_url) continue;
  const pid = r.google_place_id;
  if (!pid || !/^ChIJ[A-Za-z0-9_-]+$/.test(pid)) { problems.push(`row ${r._row} (${r.id}): no usable google_place_id`); continue; }
  try {
    const res = await fetch(`${BASE}${pid}?fields=location,displayName&languageCode=en`, { headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'location,displayName' } });
    if (!res.ok) { if (!selfTestDone) { selfTestDone = true; (await selfTest()).forEach((l) => console.log(l)); } let why = ''; try { const e = (await res.json()).error || {}; why = [e.status, e.message, ...(e.details || []).map((d) => d.reason || d.metadata?.service || '')].filter(Boolean).join(' | '); } catch { /* no body */ } problems.push(`row ${r._row} (${r.id}): Places API answered ${res.status}${res.status === 404 ? ' (unknown Place ID: invented or stale)' : ''} ${why.slice(0, 220)}`); continue; }
    const p = await res.json();
    if (!p.location) { problems.push(`row ${r._row} (${r.id}): the place has no location`); continue; }
    const name = p.displayName?.text || '';
    const same = (r.name_jp && norm(name).includes(norm(r.name_jp))) || words(r.name_en).some((w) => norm(name).includes(w));
    if (!same) problems.push(`row ${r._row} (${r.id}): WARN official name "${name}" does not look like "${r.name_en}" / "${r.name_jp}": check this Place ID`);
    r.lat = String(p.location.latitude); r.lng = String(p.location.longitude); r.coord_source = 'maps-link';
    r.map_url = `https://www.google.com/maps/search/?api=1&query=${p.location.latitude},${p.location.longitude}&query_place_id=${pid}`;
    filled++;
  } catch (e) { problems.push(`row ${r._row} (${r.id}): ${e.message}`); }
  await new Promise((s) => setTimeout(s, 120));
}
fs.writeFileSync(outFile, '﻿' + H.map(q).join(',') + '\n' + csv.rows.map((r) => (r._ncols === H.length ? H.map((h) => q(r[h])).join(',') : '')).filter(Boolean).join('\n') + '\n');
console.log(`rows: ${csv.rows.length} | coordinates filled: ${filled} | written: ${outFile}`);
problems.forEach((p) => console.log('  ' + p));
console.log('Next: python docs\\gemini\\tools\\check_gemini_output.py venue ' + outFile);
