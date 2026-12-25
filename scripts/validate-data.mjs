#!/usr/bin/env node
// Validates data/ records against data/schema/*.json. No dependencies (Node 18+).
// Usage: node scripts/validate-data.mjs [dataDir]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';
import { check } from './lib/schema-check.mjs';

const root = resolve(process.argv[2] || 'data');
const folders = { anime: 'anime', location: 'locations', hotel: 'hotels', event: 'events', venue: 'venues', ticket_link: 'tickets', transport_route: 'transport_routes' };
const errors = [];
const err = (file, msg) => errors.push(`${file}: ${msg}`);

const inJapan = (lat, lng) => lat >= 24 && lat <= 46 && lng >= 122.5 && lng <= 146.5;

const records = {}; // type -> Map(id -> record)
for (const [type, folder] of Object.entries(folders)) {
  records[type] = new Map();
  const schemaFile = join(root, 'schema', `${type}.schema.json`);
  if (!existsSync(schemaFile)) { err(schemaFile, 'schema file missing'); continue; }
  const schema = JSON.parse(readFileSync(schemaFile, 'utf8'));
  const dir = join(root, folder);
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const label = `${folder}/${f}`;
    let rec;
    try { rec = JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch (e) { err(label, `invalid JSON (${e.message})`); continue; }
    const out = [];
    check(schema, rec, '$', out);
    out.forEach((m) => err(label, m));
    if (rec.id && basename(f, '.json') !== rec.id) err(label, `file name must equal id "${rec.id}"`);
    if (rec.id) {
      if (records[type].has(rec.id)) err(label, `duplicate id "${rec.id}"`);
      records[type].set(rec.id, rec);
    }
    if (typeof rec.lat === 'number' && typeof rec.lng === 'number' && rec.country === 'JP' && !inJapan(rec.lat, rec.lng))
      err(label, `lat/lng (${rec.lat}, ${rec.lng}) is outside Japan`);
    if (rec.status === 'verified') {
      if (!rec.verified_by) err(label, 'verified record needs verified_by');
      if (!rec.verified_on) err(label, 'verified record needs verified_on');
    }
    if ((rec.status === 'checked' || rec.status === 'verified') && (!rec.sources || rec.sources.length === 0))
      err(label, `${rec.status} record needs at least one source`);
    // Decision 2026-12-03: a pilgrimage spot is confirmed by what fans broadly accept; a listing on anitabi.jp,
    // animetourism88.com or seichi-map.com is enough on its own. So a verified fan-reported anime location must cite one of those three.
    const trustedFan = (rec.sources || []).some((s) => /^https?:\/\/(www\.)?(anitabi\.jp|animetourism88\.com|seichi-map\.com)\//.test(s.url || ''));
    if (type === 'location' && rec.status === 'verified' && rec.anime_ids?.length && rec.match_confidence !== 'official' && rec.match_confidence !== 'well-documented' && !trustedFan)
      err(label, 'verified anime location needs match_confidence official or well-documented, or an anitabi.jp / animetourism88.com / seichi-map.com source (got ' + rec.match_confidence + ')');
    if (type === 'location' && rec.anime_ids?.length && !rec.interests?.includes('anime-pilgrimage'))
      err(label, 'location with anime_ids should list interest "anime-pilgrimage"');
  }
}

// References resolve
const ref = (label, kind, id, ofType) => { if (!records[ofType].has(id)) err(label, `${kind} "${id}" does not exist in ${folders[ofType]}/`); };
for (const [id, r] of records.anime) r.location_ids?.forEach((x) => ref(`anime/${id}.json`, 'location_ids', x, 'location'));
for (const [id, r] of records.location) {
  r.anime_ids?.forEach((x) => ref(`locations/${id}.json`, 'anime_ids', x, 'anime'));
  r.nearest_hotel_ids?.forEach((x) => ref(`locations/${id}.json`, 'nearest_hotel_ids', x, 'hotel'));
}
for (const [id, r] of records.hotel) {
  r.anime_ids?.forEach((x) => ref(`hotels/${id}.json`, 'anime_ids', x, 'anime'));
  r.location_ids?.forEach((x) => ref(`hotels/${id}.json`, 'location_ids', x.id, 'location'));
}
for (const [id, r] of records.event) r.anime_ids?.forEach((x) => ref(`events/${id}.json`, 'anime_ids', x, 'anime'));
for (const [id, r] of records.event) if (r.parent_event_id) ref(`events/${id}.json`, 'parent_event_id', r.parent_event_id, 'event');

// Data bank tables added 2026-12-09 (venues, tickets, airport transport) and the new hotel fields
const clusterIds = new Set();
const clFile = join(root, 'cluster-links.json');
if (existsSync(clFile)) for (const c of JSON.parse(readFileSync(clFile, 'utf8')).clusters || []) clusterIds.add(c.id);
const refCluster = (label, kind, id) => { if (clusterIds.size && !clusterIds.has(id)) err(label, `${kind} "${id}" is not a cluster in cluster-links.json`); };
for (const [id, r] of records.venue) {
  const label = `venues/${id}.json`;
  refCluster(label, 'cluster_id', r.cluster_id);
  (r.also_cluster_ids || []).forEach((x) => refCluster(label, 'also_cluster_ids', x));
  (r.nearest_hotel_ids || []).forEach((x) => ref(label, 'nearest_hotel_ids', x, 'hotel'));
  (r.anime_ids || []).forEach((x) => ref(label, 'anime_ids', x, 'anime'));
  if (typeof r.lat === 'number' !== (typeof r.lng === 'number')) err(label, 'lat and lng must both be set or both empty');
  if (r.coord_source === 'none' && typeof r.lat === 'number') err(label, 'coord_source is "none" but coordinates are set');
  if (r.coord_source !== 'none' && typeof r.lat !== 'number') err(label, `coord_source "${r.coord_source}" needs lat and lng`);
  if ((r.nearest_hotel_ids || []).length === 0 && r.walk_min_from_hotel != null) err(label, 'walk_min_from_hotel needs nearest_hotel_ids');
}
for (const [id, r] of records.ticket_link) {
  const label = `tickets/${id}.json`;
  if (!r.target_id && !r.target_name) err(label, 'needs target_id or target_name');
  const kindToType = { location: 'location', event: 'event', venue: 'venue', transport: 'transport_route' };
  if (r.target_id && !records[kindToType[r.target_type]].has(r.target_id)) err(label, `target_id "${r.target_id}" does not exist as ${r.target_type}`);
}
for (const [id, r] of records.transport_route) {
  const label = `transport_routes/${id}.json`;
  if (r.cost_jpy_max < r.cost_jpy_min) err(label, 'cost_jpy_max is below cost_jpy_min');
  if (/^c\d{3}$/.test(r.to_area)) refCluster(label, 'to_area', r.to_area);
}
for (const [id, r] of records.hotel) {
  const label = `hotels/${id}.json`;
  if (r.nightly_usd_min != null && r.nightly_usd_max != null && r.nightly_usd_max < r.nightly_usd_min) err(label, 'nightly_usd_max is below nightly_usd_min');
  (r.cluster_scores || []).forEach((c) => refCluster(label, 'cluster_scores.cluster_id', c.cluster_id));
  if (r.is_capsule === true && r.allows_children === true && r.status === 'verified') err(label, 'capsule hotel marked allows_children yes: check the source (most capsule hotels refuse children)');
}

// Verified records must not point at non-verified ones (only verified data reaches the planner)
const verifiedRefs = (label, r, list, type) => { for (const x of list) { const t = records[type].get(x); if (t && t.status !== 'verified' && r.status === 'verified') err(label, `verified record references non-verified ${type} "${x}"`); } };
for (const [id, r] of records.hotel) { verifiedRefs(`hotels/${id}.json`, r, r.anime_ids || [], 'anime'); verifiedRefs(`hotels/${id}.json`, r, (r.location_ids || []).map((x) => x.id), 'location'); }
for (const [id, r] of records.location) verifiedRefs(`locations/${id}.json`, r, r.anime_ids || [], 'anime');
for (const [id, r] of records.venue) { verifiedRefs(`venues/${id}.json`, r, r.anime_ids || [], 'anime'); verifiedRefs(`venues/${id}.json`, r, r.nearest_hotel_ids || [], 'hotel'); }

const total = Object.values(records).reduce((n, m) => n + m.size, 0);
if (errors.length) {
  console.error(`Validation FAILED: ${errors.length} problem(s) in ${total} record(s)\n`);
  errors.forEach((e) => console.error(' - ' + e));
  process.exit(1);
}
console.log(`Validation passed: ${total} record(s) (${Object.entries(records).map(([t, m]) => `${m.size} ${t}`).join(', ')})`);
