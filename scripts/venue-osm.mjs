#!/usr/bin/env node
// Fills lat, lng, osm_ref and map_url of a Gemini venue CSV from OpenStreetMap (Nominatim), never from Google.
// Project rule: coordinates come from OpenStreetMap; from Google we keep only the Place ID (allowed to store) and
// build the Maps link from it ourselves.
//
//   node scripts/venue-osm.mjs <venue.csv> [--out <file.csv>]
//
// For every row without coordinates it searches Nominatim for name_jp (then a shortened name_jp, then name_en), only inside a box
// of about +-5 km around the cluster centre, and accepts a hit only if its OSM names share a real word with our name.
// If the name is not found, the Japanese address (address_jp, column filled by Gemini) is sent to the free geocoder of the Geospatial
// Information Authority of Japan (GSI, msearch.gsi.go.jp; credit: 国土地理院), coord_source=gsi.
// Rows without a good match keep empty coordinates and are listed (a person adds them later); they are not guessed.
//   lat, lng, osm_ref=node/123, coord_source=osm
//   map_url = https://www.google.com/maps/search/?api=1&query=NAME&query_place_id=ChIJ...   (built from the Place ID, or from the name)
// Nominatim rules: one request per second, an identifying User-Agent. Output: <name>.osm.csv. No dependencies (Node 18+).
import fs from 'node:fs';
import { parseCsv } from './lib/csv.mjs';

const args = process.argv.slice(2);
const file = args[0];
if (!file || file.startsWith('--')) { console.error('usage: node scripts/venue-osm.mjs <venue.csv> [--out file.csv]'); process.exit(2); }
const oi = args.indexOf('--out');
const outFile = oi >= 0 ? args[oi + 1] : file.replace(/\.csv$/i, '') + '.osm.csv';
const BASE = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org/search';
const BOX = 0.05; // degrees, about 5 km

const ref = JSON.parse(fs.readFileSync(new URL('../docs/gemini/inputs/reference.json', import.meta.url), 'utf8'));
const csv = parseCsv(fs.readFileSync(file, 'utf8'));
const H = csv.header;
for (const c of ['id', 'name_en', 'name_jp', 'cluster_id', 'google_place_id', 'map_url', 'lat', 'lng', 'osm_ref', 'coord_source']) if (!H.includes(c)) { console.error(`missing column ${c}`); process.exit(2); }

const norm = (s) => (s || '').toLowerCase().replace(/[\s　・･\-–—_'’"“”「」『』()（）\[\]【】,.!?]/g, '');
const jpTokens = (s) => (s || '').split(/[\s　・･（）()「」『』]+/).map((x) => x.replace(/(本店|支店|駅前店|店)$/u, '')).filter((x) => x.length >= 2);
const enTokens = (s) => (s || '').toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !['station', 'branch', 'main', 'restaurant', 'cafe', 'shop', 'store'].includes(w));
const queries = (r) => {
  const q = [];
  if (r.name_jp) { q.push(r.name_jp); const t = jpTokens(r.name_jp).sort((a, b) => b.length - a.length)[0]; if (t && t !== r.name_jp) q.push(t); }
  if (r.name_en) q.push(r.name_en.replace(/\(.*?\)/g, '').trim());
  return [...new Set(q.filter(Boolean))];
};
const matches = (r, hit) => {
  const names = norm([hit.display_name, ...Object.values(hit.namedetails || {})].join(' '));
  return jpTokens(r.name_jp).some((t) => names.includes(norm(t))) || enTokens(r.name_en).some((t) => names.includes(t));
};
const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
async function search(q, c) {
  const url = `${BASE}?${new URLSearchParams({ q, format: 'jsonv2', limit: '5', namedetails: '1', bounded: '1', viewbox: `${c.lng - BOX},${c.lat + BOX},${c.lng + BOX},${c.lat - BOX}` })}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'hotelmanga-data-bank/1.0 (venue coordinate check)', 'Accept-Language': 'ja,en' } });
      if (res.ok) return await res.json();
      if (res.status !== 429 && res.status < 500) return [];
    } catch { /* retry */ }
    await sleep(2500);
  }
  return null;
}
const GSI = process.env.GSI_URL || 'https://msearch.gsi.go.jp/address-search/AddressSearch';
// GSI wants a bare address: no 〒/zip, no 番地/号 words, no building name after a space.
function addressVariants(a0) {
  const a = a0.normalize('NFKC').replace(/[\u2212\u2010\u2011\u2013\u2014\uFF0D]/g, '-');
  const base = a.replace(/〒?\s*\d{3}-?\d{4}\s*/u, '').trim();
  const noBuilding = base.split(/[\s　]+/u)[0];
  const plain = noBuilding.replace(/番地$/u, '').replace(/(\d+)番地?(\d+)号?/u, '$1-$2').replace(/(\d+)番地?$/u, '$1');
  const chome = plain.replace(/(\d+)丁目(\d+)/u, '$1-$2');
  return [...new Set([noBuilding, plain, chome])].filter(Boolean);
}
async function gsi(address, c) {
  const city = (address.normalize('NFKC').replace(/〒?\s*\d{3}-?\d{4}\s*/u, '').replace(/^(.+?[都道府県]).+?郡/u, '$1').match(/^.+?[都道府県].+?[市区町村郡]/u) || [address])[0];
  for (const q of addressVariants(address)) {
    try {
      const res = await fetch(`${GSI}?${new URLSearchParams({ q })}`, { headers: { 'User-Agent': 'hotelmanga-data-bank/1.0 (venue coordinate check)' } });
      if (!res.ok) continue;
      const list = await res.json();
      for (const f of Array.isArray(list) ? list : []) {
        const [lng, lat] = f.geometry?.coordinates || [];
        if (!Number.isFinite(lat) || !(f.properties?.title || '').startsWith(city)) continue;
        if (Math.abs(lat - c.lat) <= BOX * 1.6 && Math.abs(lng - c.lng) <= BOX * 1.6) return { lat, lng };
      }
    } catch { /* no answer */ }
    await sleep(300);
  }
  return null;
}
const q2 = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const lines = []; let filled = 0; let viaGsi = 0; const missing = [];
for (const r of csv.rows) {
  if (r._ncols !== H.length) { lines.push(null); missing.push(`row ${r._row}: ${r._ncols} cells, header has ${H.length} (row dropped: ask Gemini to redo it)`); continue; }
  const c = ref.clusters[r.cluster_id];
  if (!r.lat && !r.lng && c) {
    let found = null;
    // A printed address beats a name match (chains have many branches): try the GSI geocoder first.
    if (H.includes('address_jp') && r.address_jp) {
      const g0 = await gsi(r.address_jp, c); await sleep(400);
      if (g0) { r.lat = String(g0.lat); r.lng = String(g0.lng); r.coord_source = 'gsi'; filled++; viaGsi++; }
    }
    if (!r.lat) for (const q of queries(r)) {
      const hits = await search(q, c); await sleep(1100);
      if (hits === null) { missing.push(`${r.id}: Nominatim did not answer (try again later)`); break; }
      found = hits.find((h) => matches(r, h)); if (found) break;
    }
    if (r.lat) { /* coordinates from the address */ }
    else if (found) { r.lat = found.lat; r.lng = found.lon; r.osm_ref = `${found.osm_type}/${found.osm_id}`; r.coord_source = 'osm'; filled++; }
    else if (H.includes('address_jp') && r.address_jp) {
      const g = await gsi(r.address_jp, c); await sleep(400);
      if (g) { r.lat = String(g.lat); r.lng = String(g.lng); r.coord_source = 'gsi'; filled++; viaGsi++; }
      else missing.push(`${r.id}: not found by name in OpenStreetMap and the address "${r.address_jp}" was not found by the GSI geocoder: coordinates stay empty`);
    }
    else if (!missing.some((m) => m.startsWith(r.id + ':'))) missing.push(`${r.id}: not found in OpenStreetMap (name "${r.name_jp || r.name_en}"): coordinates stay empty`);
  }
  if (!r.map_url) {
    const name = encodeURIComponent(r.name_jp || r.name_en);
    r.map_url = `https://www.google.com/maps/search/?api=1&query=${name}${/^ChIJ[A-Za-z0-9_-]+$/.test(r.google_place_id) ? `&query_place_id=${r.google_place_id}` : ''}`;
  }
  lines.push(H.map((h) => q2(r[h])).join(','));
}
fs.writeFileSync(outFile, '﻿' + H.map(q2).join(',') + '\n' + lines.filter(Boolean).join('\n') + '\n');
console.log(`rows: ${csv.rows.length} | coordinates found: ${filled} (${viaGsi} by address, GSI) | written: ${outFile}`);
missing.forEach((m) => console.log('  ' + m));
console.log('Next: python docs\\gemini\\tools\\check_gemini_output.py venue ' + outFile);
