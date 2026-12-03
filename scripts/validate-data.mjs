#!/usr/bin/env node
// Validates data/ records against data/schema/*.json. No dependencies (Node 18+).
// Usage: node scripts/validate-data.mjs [dataDir]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';

const root = resolve(process.argv[2] || 'data');
const folders = { anime: 'anime', location: 'locations', hotel: 'hotels', event: 'events' };
const errors = [];
const err = (file, msg) => errors.push(`${file}: ${msg}`);

// Minimal JSON Schema subset: type, const, enum, required, properties,
// additionalProperties:false, items, minItems, uniqueItems, minLength, pattern, minimum, maximum.
function check(schema, value, path, out) {
  if (schema.const !== undefined && value !== schema.const) out.push(`${path}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) out.push(`${path}: must be one of ${schema.enum.join('|')} (got ${JSON.stringify(value)})`);
  if (schema.type) {
    const types = [].concat(schema.type);
    const t = value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;
    const ok = types.some((x) => x === t || (x === 'number' && t === 'integer'));
    if (!ok) { out.push(`${path}: expected ${types.join('|')}, got ${t}`); return; }
  }
  if (typeof value === 'string') {
    if (schema.minLength && value.length < schema.minLength) out.push(`${path}: too short`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) out.push(`${path}: "${value}" does not match ${schema.pattern}`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) out.push(`${path}: below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) out.push(`${path}: above ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) out.push(`${path}: needs at least ${schema.minItems} item(s)`);
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) out.push(`${path}: duplicate items`);
    if (schema.items) value.forEach((v, i) => check(schema.items, v, `${path}[${i}]`, out));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const k of schema.required || []) if (!(k in value)) out.push(`${path}.${k}: required field missing`);
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) check(props[k], v, `${path}.${k}`, out);
      else if (schema.additionalProperties === false) out.push(`${path}.${k}: unknown field`);
    }
  }
}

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

// Verified records must not point at non-verified ones (only verified data reaches the planner)
const verifiedRefs = (label, r, list, type) => { for (const x of list) { const t = records[type].get(x); if (t && t.status !== 'verified' && r.status === 'verified') err(label, `verified record references non-verified ${type} "${x}"`); } };
for (const [id, r] of records.hotel) { verifiedRefs(`hotels/${id}.json`, r, r.anime_ids || [], 'anime'); verifiedRefs(`hotels/${id}.json`, r, (r.location_ids || []).map((x) => x.id), 'location'); }
for (const [id, r] of records.location) verifiedRefs(`locations/${id}.json`, r, r.anime_ids || [], 'anime');

const total = Object.values(records).reduce((n, m) => n + m.size, 0);
if (errors.length) {
  console.error(`Validation FAILED: ${errors.length} problem(s) in ${total} record(s)\n`);
  errors.forEach((e) => console.error(' - ' + e));
  process.exit(1);
}
console.log(`Validation passed: ${total} record(s) (${Object.entries(records).map(([t, m]) => `${m.size} ${t}`).join(', ')})`);
