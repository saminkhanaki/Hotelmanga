#!/usr/bin/env node
// Turns the filled data-bank sheets (exported as CSV) into JSON records.
//
//   node scripts/import-bank.mjs <kind> <file.csv> [options]
//
// kinds:  venue | ticket | transport | event | hotel-fields | hotels
//   venue         sheet "venue"            -> venues/<id>.json
//   ticket        sheet "ticket_link"      -> tickets/<id>.json
//   transport     sheet "transport_route"  -> transport_routes/<id>.json
//   event         Gemini job 6 table (events, exhibitions, single stamp-rally spots) -> events/<id>.json
//   hotel-fields  sheet "hotel_additions"  -> patches for the existing hotel records (new traveller-need and price fields)
//   hotels        Job 1 table (cluster_id, hotel, google_maps_link, ...) -> new hotel drafts, or cluster_scores patches for existing hotels
//
// options:
//   --out <dir>            where drafts go (default ../HotelManga/03-Phase2-Build/drafts, next to this repo, NOT inside it: the repo is public)
//   --into-repo            also write every row whose status is "verified" into data/ (needs --verified-by and --verified-on)
//   --verified-by <name>   who verified (default: none, then --into-repo refuses)
//   --verified-on <date>   YYYY-MM-DD
//   --today <date>         override today's date (tests)
//
// Review flow: the sheet row says draft -> Claude reviews and sets checked -> Samin sets verified. Only verified rows can go into the repo.
// The checks of every row run before anything is written; a row with a problem is listed and skipped, never half-written.
// No dependencies (Node 18+). Exit code 1 when any row had an ERROR.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './lib/csv.mjs';
import { check } from './lib/schema-check.mjs';
import { RULES, minReviewsFor } from './lib/hotel-rules.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const kind = args[0], file = args[1];
const opt = (name, dflt = null) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const flag = (name) => args.includes(name);
const TODAY = opt('--today', new Date().toISOString().slice(0, 10));
const OUT = path.resolve(opt('--out', path.join(root, '..', 'HotelManga', '03-Phase2-Build', 'drafts')));
const INTO = flag('--into-repo');
const VBY = opt('--verified-by'), VON = opt('--verified-on');

if (!['venue', 'ticket', 'transport', 'event', 'hotel-fields', 'hotels'].includes(kind) || !file) {
  console.error('usage: node scripts/import-bank.mjs <venue|ticket|transport|event|hotel-fields|hotels> <file.csv> [--out dir] [--into-repo --verified-by NAME --verified-on YYYY-MM-DD]');
  process.exit(2);
}
if (INTO && (!VBY || !/^\d{4}-\d{2}-\d{2}$/.test(VON || ''))) { console.error('--into-repo needs --verified-by NAME and --verified-on YYYY-MM-DD'); process.exit(2); }

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const schemaOf = (n) => readJson(path.join(root, 'data/schema', `${n}.schema.json`));
const index = readJson(path.join(root, 'data/index.json'));
const clusterById = new Map(index.clusters.map((c) => [c.id, c]));
const locById = new Map(index.locations.map((l) => [l.id, l]));
const hotelFile = (id) => path.join(root, 'data/hotels', `${id}.json`);
const existingHotelIds = new Set(fs.readdirSync(path.join(root, 'data/hotels')).map((f) => f.replace(/\.json$/, '')));

// ------------------------------------------------------------------ cell helpers
const problems = [];
const add = (level, row, col, msg) => problems.push({ level, row, col, msg });
const list = (s) => (s ? s.split('|').map((x) => x.trim()).filter(Boolean) : []);
const slug = (s) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const YN = { yes: true, y: true, true: true, no: false, n: false, false: false };
function yn(r, col, { required = false } = {}) {
  const v = (r[col] ?? '').toLowerCase();
  if (v === '') { if (required) add('WARN', r._row, col, 'empty (unknown). Never guessed, stays null'); return null; }
  if (v === 'unknown' || v === 'نامشخص') return null; // "unknown" is a real answer: kept as null, never turned into no
  if (!(v in YN)) { add('ERROR', r._row, col, `must be yes or no (got "${r[col]}")`); return null; }
  return YN[v];
}
function int(r, col) { const v = r[col]; if (v === '' || v == null) return null; const n = Number(v.replace(/[,¥\s]/g, '')); if (!Number.isFinite(n) || !Number.isInteger(n)) { add('ERROR', r._row, col, `must be a whole number (got "${v}")`); return null; } return n; }
function num(r, col) { const v = r[col]; if (v === '' || v == null) return null; const n = Number(v.replace(/[,\s]/g, '')); if (!Number.isFinite(n)) { add('ERROR', r._row, col, `must be a number (got "${v}")`); return null; } return n; }
function url(r, col) { const v = r[col]; if (!v) return null; if (!/^https?:\/\/\S+$/.test(v)) { add('ERROR', r._row, col, `not a web address (got "${v}")`); return null; } return v; }
function sources(r, accessed) {
  const urls = list(r.source_urls);
  if (!urls.length) add('ERROR', r._row, 'source_urls', 'no source, no row');
  urls.forEach((u) => { if (!/^https?:\/\/\S+$/.test(u)) add('ERROR', r._row, 'source_urls', `not a web address: ${u}`); });
  if (urls.length && !r.source_note) add('ERROR', r._row, 'source_note', 'say what the sources support');
  return urls.map((u) => ({ url: u, supports: r.source_note || '(not stated)', accessed }));
}
function coordsFromLink(u) {
  if (!u) return null;
  const pats = [/@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/, /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/, /[?&](?:query|q|ll|destination)=(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/];
  for (const p of pats) { const m = u.match(p); if (m) return { lat: +m[1], lng: +m[2] }; }
  return null;
}
const inJapan = (c) => c.lat >= 24 && c.lat <= 46 && c.lng >= 122.5 && c.lng <= 146.5;
const km = (a, b) => { const R = 6371, r = Math.PI / 180; const x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
function clusterRef(r, col, id) { if (!clusterById.has(id)) { add('ERROR', r._row, col, `unknown cluster "${id}"`); return false; } return true; }
function statusOf(r) { const s = (r.status || 'draft').toLowerCase(); if (!['draft', 'checked', 'verified'].includes(s)) { add('ERROR', r._row, 'status', `must be draft, checked or verified (got "${r.status}")`); return 'draft'; } return s; }
function requireCols(header, cols) { const miss = cols.filter((c) => !header.includes(c)); if (miss.length) { console.error(`The file is missing these columns: ${miss.join(', ')}`); process.exit(2); } }
function finish(rec, status) {
  if (status === 'verified') { rec.verified_by = VBY; rec.verified_on = VON; }
  return rec;
}

// ------------------------------------------------------------------ converters (one row -> one record)
const VENUE_KINDS = schemaOf('venue').properties.kind.enum;
function toVenue(r) {
  const status = statusOf(r);
  const id = r.id; if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id || '')) add('ERROR', r._row, 'id', `must be a lowercase slug (got "${id}")`);
  if (!VENUE_KINDS.includes(r.kind)) add('ERROR', r._row, 'kind', `pick one of ${VENUE_KINDS.join(', ')}`);
  if (clusterRef(r, 'cluster_id', r.cluster_id)) { /* ok */ }
  const also = list(r.also_cluster_ids); also.forEach((c) => clusterRef(r, 'also_cluster_ids', c));
  let lat = num(r, 'lat'), lng = num(r, 'lng'), coord_source = (r.coord_source || '').toLowerCase();
  if (lat === null || lng === null) {
    const c = coordsFromLink(r.map_url);
    if (c) { lat = c.lat; lng = c.lng; coord_source = 'maps-link'; } else { lat = null; lng = null; coord_source = 'none'; add('WARN', r._row, 'lat/lng', 'no coordinates in the Maps link; the OSM script must fill them'); }
  } else if (!['osm', 'gsi', 'maps-link'].includes(coord_source)) coord_source = 'maps-link';
  if (lat !== null && !inJapan({ lat, lng })) add('ERROR', r._row, 'lat/lng', `(${lat}, ${lng}) is outside Japan`);
  if (lat !== null && clusterById.has(r.cluster_id)) {
    const cc = clusterById.get(r.cluster_id).centre, lim = clusterById.get(r.cluster_id).area === 'urban' || clusterById.get(r.cluster_id).mode === 'walk_transit' ? 8 : 70;
    const d = km({ lat, lng }, cc); if (d > lim) add('ERROR', r._row, 'lat/lng', `${d.toFixed(1)} km from the cluster centre (limit ${lim} km): wrong place?`);
  }
  const nearest = list(r.nearest_hotel_ids); nearest.forEach((h) => { if (!index.hotels.some((x) => x.id === h)) add('ERROR', r._row, 'nearest_hotel_ids', `unknown hotel "${h}"`); });
  const animeIds = list(r.anime_ids); animeIds.forEach((a) => { if (!index.anime.some((x) => x.id === a)) add('ERROR', r._row, 'anime_ids', `unknown anime "${a}"`); });
  if (!r.google_place_id) add('WARN', r._row, 'google_place_id', 'empty: a later Places lookup must fill it (never invented)');
  const rec = {
    id, type: 'venue', country: 'JP', status, sources: sources(r, r.last_checked || TODAY), verified_by: null, verified_on: null, updated: TODAY,
    name_en: r.name_en, ...(r.name_jp ? { name_jp: r.name_jp } : {}), kind: r.kind, cluster_id: r.cluster_id,
    ...(also.length ? { also_cluster_ids: also } : {}), google_place_id: r.google_place_id || null, ...(r.osm_ref ? { osm_ref: r.osm_ref } : {}), ...(r.address_jp ? { address_jp: r.address_jp } : {}),
    lat, lng, coord_source, nearest_hotel_ids: nearest, walk_min_from_hotel: int(r, 'walk_min_from_hotel'),
    price_band: r.price_band, hours_note: r.hours_note, ...(r.closed_days ? { closed_days: r.closed_days } : {}),
    reservation_needed: (r.reservation_needed || '').toLowerCase(), reservation_url: url(r, 'reservation_url'),
    solo_friendly: yn(r, 'solo_friendly'), vegetarian_option: yn(r, 'vegetarian_option'), ...(r.halal_note ? { halal_note: r.halal_note } : {}),
    anime_ids: animeIds, why_pick: r.why_pick, map_url: url(r, 'map_url') ?? r.map_url,
  };
  return { id, status, rec: finish(rec, status), folder: 'venues', schema: 'venue' };
}
function toTicket(r) {
  const status = statusOf(r);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.id || '')) add('ERROR', r._row, 'id', `must be a lowercase slug (got "${r.id}")`);
  const tt = (r.target_type || '').toLowerCase();
  if (r.target_id && !r.target_id.match(/^[a-z0-9]+(-[a-z0-9]+)*$/)) add('ERROR', r._row, 'target_id', 'must be an id slug');
  if (!r.target_id && !r.target_name) add('ERROR', r._row, 'target_id', 'give target_id or target_name');
  if (r.target_id && tt === 'location' && !locById.has(r.target_id)) add('ERROR', r._row, 'target_id', `"${r.target_id}" is not a verified place in the bank (leave empty and fill target_name instead)`);
  if (r.target_id && tt === 'event' && !index.events.some((e) => e.id === r.target_id)) add('ERROR', r._row, 'target_id', `"${r.target_id}" is not a verified event in the bank`);
  const last = r.last_checked; if (!/^\d{4}-\d{2}-\d{2}$/.test(last || '')) add('ERROR', r._row, 'last_checked', 'use YYYY-MM-DD');
  const rec = {
    id: r.id, type: 'ticket_link', country: 'JP', status, sources: sources(r, /^\d{4}-\d{2}-\d{2}$/.test(last || '') ? last : TODAY), verified_by: null, verified_on: null, updated: TODAY,
    target_type: tt, target_id: r.target_id || null, target_name: r.target_name || null, title: r.title, official_url: url(r, 'official_url') ?? r.official_url,
    affiliate_url: url(r, 'affiliate_url'), sale_opens_rule: r.sale_opens_rule, sells_out_risk: (r.sells_out_risk || '').toLowerCase(), needs_passport_name: yn(r, 'needs_passport_name'),
    ...(r.price_note ? { price_note: r.price_note } : {}), ...(r.language_note ? { language_note: r.language_note } : {}), ...(r.book_how_far_ahead ? { book_how_far_ahead: r.book_how_far_ahead } : {}),
    last_checked: last,
  };
  return { id: r.id, status, rec: finish(rec, status), folder: 'tickets', schema: 'ticket_link' };
}
function toTransport(r) {
  const status = statusOf(r);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.id || '')) add('ERROR', r._row, 'id', `must be a lowercase slug (got "${r.id}")`);
  const last = r.last_checked; if (!/^\d{4}-\d{2}-\d{2}$/.test(last || '')) add('ERROR', r._row, 'last_checked', 'use YYYY-MM-DD');
  const to = r.to_area; if (/^c\d{3}$/.test(to || '')) clusterRef(r, 'to_area', to);
  const mn = int(r, 'cost_jpy_min'), mx = int(r, 'cost_jpy_max'); if (mn !== null && mx !== null && mx < mn) add('ERROR', r._row, 'cost_jpy_max', 'below cost_jpy_min');
  const rec = {
    id: r.id, type: 'transport_route', country: 'JP', status, sources: sources(r, /^\d{4}-\d{2}-\d{2}$/.test(last || '') ? last : TODAY), verified_by: null, verified_on: null, updated: TODAY,
    from_airport: (r.from_airport || '').toUpperCase(), to_area: to, mode: (r.mode || '').toLowerCase(), typical_minutes: int(r, 'typical_minutes'), cost_jpy_min: mn, cost_jpy_max: mx,
    howto_note: r.howto_note, booking_url: url(r, 'booking_url'), ...(r.late_night_note ? { late_night_note: r.late_night_note } : {}), ...(r.luggage_note ? { luggage_note: r.luggage_note } : {}),
    last_checked: last,
  };
  return { id: r.id, status, rec: finish(rec, status), folder: 'transport_routes', schema: 'transport_route' };
}

// event: an exhibition, festival, convention, collab cafe, stamp rally, or ONE spot of a stamp rally (parent_event_id). Coordinates come from map_url.
const EVENT_KINDS = schemaOf('event').properties.kind.enum;
function toEvent(r) {
  const status = statusOf(r);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.id || '')) add('ERROR', r._row, 'id', `must be a lowercase slug (got "${r.id}")`);
  if (!EVENT_KINDS.includes(r.kind)) add('ERROR', r._row, 'kind', `pick one of ${EVENT_KINDS.join(', ')}`);
  const animeIds = list(r.anime_ids); animeIds.forEach((a) => { if (!index.anime.some((x) => x.id === a)) add('ERROR', r._row, 'anime_ids', `unknown anime "${a}"`); });
  const recur = (r.recurrence || '').toLowerCase(); if (!['annual', 'one-off'].includes(recur)) add('ERROR', r._row, 'recurrence', 'annual or one-off');
  const date = (col) => { const v = r[col]; if (!v) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) { add('ERROR', r._row, col, `use YYYY-MM-DD (got "${v}")`); return null; } return v; };
  const start = date('start'), end = date('end');
  if (start && end && end < start) add('ERROR', r._row, 'end', 'before start');
  if (recur === 'one-off' && !start) add('ERROR', r._row, 'start', 'a one-off event needs a start date');
  const typical = start ? Number(start.slice(5, 7)) : int(r, 'typical_month');
  if (!typical || typical < 1 || typical > 12) add('ERROR', r._row, 'typical_month', 'no start date, so typical_month (1-12) is needed');
  if (!r.city) add('ERROR', r._row, 'city', 'required'); if (!r.prefecture) add('ERROR', r._row, 'prefecture', 'required');
  const c = coordsFromLink(r.map_url);
  if (!c) add('WARN', r._row, 'map_url', 'no coordinates in the Maps link: the event has no point on the map');
  else if (!inJapan(c)) add('ERROR', r._row, 'map_url', `(${c.lat}, ${c.lng}) is outside Japan`);
  const parent = r.parent_event_id || '';
  if (parent && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(parent)) add('ERROR', r._row, 'parent_event_id', 'must be an id slug');
  if (parent && !index.events.some((e) => e.id === parent) && !csv.rows.some((x) => x.id === parent)) add('WARN', r._row, 'parent_event_id', `"${parent}" is neither a verified event nor a row of this file`);
  const cfy = r.confirmed_for_year ? int(r, 'confirmed_for_year') : (start ? Number(start.slice(0, 4)) : null);
  const rec = {
    id: r.id, type: 'event', country: 'JP', status, sources: sources(r, r.last_checked || TODAY), verified_by: null, verified_on: null, updated: TODAY,
    ...(r.notes ? { notes: r.notes } : {}), name: r.name, kind: r.kind, anime_ids: animeIds, city: r.city, prefecture: r.prefecture,
    ...(r.venue ? { venue: r.venue } : {}), ...(c ? { lat: c.lat, lng: c.lng } : {}), recurrence: recur, start, end, typical_month: typical,
    official_url: url(r, 'official_url'), confirmed_for_year: cfy, ticket_url: url(r, 'ticket_url'),
    ...(r.hours_note ? { hours_note: r.hours_note } : {}), ...(r.closed_days ? { closed_days: r.closed_days } : {}), ...(r.price_note ? { price_note: r.price_note } : {}),
    ...(parent ? { parent_event_id: parent } : {}),
  };
  return { id: r.id, status, rec: finish(rec, status), folder: 'events', schema: 'event' };
}

// hotel-fields: a PATCH for an existing hotel (never a whole new record)
const STYLES = schemaOf('hotel').properties.styles_confirmed.items.enum;
const QUALITY_CLASSES = schemaOf('hotel').properties.quality_class.enum;
function toHotelPatch(r) {
  const status = statusOf(r);
  const id = r.hotel_id;
  if (!existingHotelIds.has(id)) add('ERROR', r._row, 'hotel_id', `no hotel record "${id}" in data/hotels`);
  const styles = list(r.styles_confirmed); styles.forEach((s) => { if (!STYLES.includes(s)) add('ERROR', r._row, 'styles_confirmed', `"${s}" is not one of ${STYLES.join(', ')}`); });
  const gp = (r.gender_policy || '').toLowerCase(); if (gp && !['mixed', 'women-only', 'men-only'].includes(gp)) add('ERROR', r._row, 'gender_policy', 'mixed, women-only or men-only');
  const pid = r.google_place_id; if (pid && !/^ChIJ[A-Za-z0-9_-]+$/.test(pid)) add('ERROR', r._row, 'google_place_id', 'must look like ChIJ... (copy it, never invent it)');
  const aid = r.agoda_hotel_id ? int(r, 'agoda_hotel_id') : null;
  const mn = num(r, 'nightly_usd_min'), mx = num(r, 'nightly_usd_max'); if (mn !== null && mx !== null && mx < mn) add('ERROR', r._row, 'nightly_usd_max', 'below nightly_usd_min');
  const qc = (r.quality_class || '').toLowerCase(); if (qc && !QUALITY_CLASSES.includes(qc)) add('ERROR', r._row, 'quality_class', `"${r.quality_class}" is not one of ${QUALITY_CLASSES.join(', ')} (leave it empty when unknown)`);
  const cap = yn(r, 'is_capsule'), kids = yn(r, 'allows_children');
  if (cap === true && kids === true) add('WARN', r._row, 'allows_children', 'capsule hotel with children allowed: check the source');
  if (cap === true && !styles.includes('capsule-cyberpunk') && styles.length) add('WARN', r._row, 'styles_confirmed', 'is_capsule yes but no capsule-cyberpunk style');
  const patch = {
    ...(styles.length ? { styles_confirmed: styles } : {}), ...(mn !== null ? { nightly_usd_min: mn } : {}), ...(mx !== null ? { nightly_usd_max: mx } : {}),
    ...(aid !== null ? { agoda_hotel_id: aid } : {}), ...(pid ? { google_place_id: pid } : {}),
    ...(yn(r, 'pet_friendly') !== null ? { pet_friendly: yn(r, 'pet_friendly') } : {}), ...(kids !== null ? { allows_children: kids } : {}),
    ...(r.children_note ? { children_note: r.children_note } : {}), ...(cap !== null ? { is_capsule: cap } : {}), ...(gp ? { gender_policy: gp } : {}),
    ...(r.nearest_station ? { nearest_station: r.nearest_station } : {}), ...(r.station_walk_min !== '' && r.station_walk_min != null ? { station_walk_min: int(r, 'station_walk_min') } : {}),
    ...(r.checkin_note ? { checkin_note: r.checkin_note } : {}), ...(r.luggage_note ? { luggage_note: r.luggage_note } : {}),
    ...(qc && QUALITY_CLASSES.includes(qc) ? { quality_class: qc, ...(r.quality_class_note ? { quality_class_note: r.quality_class_note } : {}), quality_class_source: 'human' } : {}),
  };
  if (!Object.keys(patch).length) add('WARN', r._row, '-', 'no new field filled for this hotel');
  return { id, status, patch, newSources: sources(r, TODAY), kindOf: 'hotel-patch' };
}
// validate a patch by merging it into the existing record and running the hotel schema over the result
function applyHotelPatch(base, p, status) {
  const rec = { ...base, ...p.patch, updated: TODAY };
  const known = new Set((rec.sources || []).map((s) => s.url));
  rec.sources = [...(rec.sources || []), ...p.newSources.filter((s) => !known.has(s.url))];
  if (p.cluster_scores) { const by = new Map((rec.cluster_scores || []).map((c) => [c.cluster_id, c])); p.cluster_scores.forEach((c) => by.set(c.cluster_id, { ...by.get(c.cluster_id), ...c })); rec.cluster_scores = [...by.values()]; }
  if (status === 'verified') { rec.status = 'verified'; rec.verified_by = VBY; rec.verified_on = VON; }
  return rec;
}

// hotels (Job 1): new hotel drafts or cluster_scores patches
const clusterAnime = (cid) => [...new Set((clusterById.get(cid)?.place_ids || []).flatMap((p) => locById.get(p)?.anime_ids || []))].sort();
function clusterPlace(cid) { // "Kyoto / Uji - 平等院" -> { prefecture: 'Kyoto', city: 'Uji' }
  const m = (clusterById.get(cid)?.name || '').match(/^([^/]+?)\s*\/\s*([^-]+?)\s*-/); return m ? { prefecture: m[1].trim(), city: m[2].trim() } : { prefecture: null, city: null };
}
const ENGLISH_PART = (s) => s.split(/[（(]/)[0].replace(/[　-ヿ一-鿿].*$/u, '').replace(/[\/／|｜].*$/, '').trim();
function hotelCandidates(rows) {
  const groups = new Map();
  for (const r of rows) {
    const status = statusOf(r);
    if (!r.cluster_id || !clusterRef(r, 'cluster_id', r.cluster_id)) continue;
    const name = r.hotel_id ? r.hotel_id : ENGLISH_PART(r.hotel || '') || (r.hotel || '');
    const id = r.hotel_id || slug(name);
    if (!id) { add('ERROR', r._row, 'hotel', 'no hotel name'); continue; }
    const c = coordsFromLink(r.google_maps_link);
    if (!c) add('ERROR', r._row, 'google_maps_link', 'no coordinates in the Maps link (open the hotel page in Maps and copy the long link)');
    else {
      if (!inJapan(c)) add('ERROR', r._row, 'google_maps_link', `(${c.lat}, ${c.lng}) is outside Japan`);
      const cl = clusterById.get(r.cluster_id), lim = cl.area === 'urban' || cl.mode === 'walk_transit' ? 8 : 70, d = km(c, cl.centre);
      if (d > lim) add('ERROR', r._row, 'google_maps_link', `${d.toFixed(1)} km from the centre of ${r.cluster_id} (limit ${lim} km straight line)`);
    }
    const sc = { cluster_id: r.cluster_id };
    if (r.mood_user !== undefined && r.mood_user !== '') sc.mood_user = num(r, 'mood_user');
    if (r.mood_claude !== undefined && r.mood_claude !== '') sc.mood_claude = num(r, 'mood_claude');
    const xp = r.extra_point === '' || r.extra_point === undefined ? null : int(r, 'extra_point');
    if (xp !== null && (xp < 0 || xp > 10)) add('ERROR', r._row, 'extra_point', '0 to 10');
    if (xp !== null) { sc.extra_direct = xp === 10; sc.extra_points = Math.min(9, xp); if (xp !== 10 && !r.extra_reason) add('WARN', r._row, 'extra_reason', 'extra points without a reason'); } else sc.extra_direct = false;
    const g = groups.get(id) || { id, name, rows: [], scores: new Map(), maps: c, status, srcs: [], flags: {}, notes: [], extra: [], overrides: {} };
    g.rows.push(r); g.scores.set(r.cluster_id, { ...g.scores.get(r.cluster_id), ...sc });
    g.srcs.push(...sources(r, TODAY)); if (r.notes) g.notes.push(r.notes); if (r.extra_reason) g.extra.push(r.extra_reason);
    for (const col of ['pet_friendly', 'allows_children', 'is_capsule']) { const v = yn(r, col); if (v !== null) g.flags[col] = v; }
    if (r.children_note) g.flags.children_note = r.children_note;
    const gp = (r.gender_policy || '').toLowerCase(); if (gp) { if (!['mixed', 'women-only', 'men-only'].includes(gp)) add('ERROR', r._row, 'gender_policy', 'mixed, women-only or men-only'); else g.flags.gender_policy = gp; }
    for (const col of ['prefecture', 'city', 'name_en', 'name_jp', 'categories', 'styles_confirmed', 'agoda_link']) if (r[col]) g.overrides[col] = r[col];
    if (r.agoda_rating) { const sc = +r.agoda_rating, rv = +r.agoda_reviews; if (!(sc >= 0 && sc <= 10) || !Number.isInteger(rv) || rv < 0) add('ERROR', r._row, 'agoda_rating', 'score 0-10 and a whole number of reviews'); else g.overrides.guest_rating = { platform: 'Agoda', score: sc, reviews: rv, ...(r.agoda_link ? { source_url: r.agoda_link } : {}) }; }
    if (g.overrides.guest_rating) { const gr = g.overrides.guest_rating, min = minReviewsFor('Agoda'); if (gr.score < RULES.gate.min_guest_score || gr.reviews < min) add('ERROR', r._row, 'agoda_rating', `below the hotel gate: Agoda needs score >= ${RULES.gate.min_guest_score} and >= ${min} reviews (hotel-rules.json)`); }
    if (r.agoda_id) { const a = +r.agoda_id; if (!Number.isInteger(a) || a < 1) add('ERROR', r._row, 'agoda_id', 'must be a whole number'); else g.overrides.agoda_id = a; }
    if (c && !g.maps) g.maps = c;
    if (statusOf(r) !== 'verified') g.status = statusOf(r) === 'draft' || g.status === 'draft' ? 'draft' : 'checked'; else if (g.rows.length === 1) g.status = 'verified';
    groups.set(id, g);
  }
  return [...groups.values()];
}
function toNewHotel(g) {
  const first = g.rows[0], cid = first.cluster_id, place = clusterPlace(cid);
  const jp = (first.hotel || '').match(/[　-ヿ一-鿿][　-ヿ一-鿿\s・ー]*/u);
  const cats = new Set(['anime-pilgrimage']);
  const text = g.extra.join(' ').toLowerCase();
  if (g.flags.is_capsule) cats.add('capsule-cyberpunk');
  if (/ryokan|onsen inn|traditional/.test(text)) cats.add('ryokan');
  if (/manga/.test(text)) cats.add('manga-sleepover');
  if (/theme|character|collab/.test(text)) cats.add('character-themed');
  if (/otaku|akihabara|nakano|ikebukuro/.test(text)) cats.add('otaku-districts');
  if (cats.size === 1) cats.add('general');
  const anime = new Set(); for (const cid2 of g.scores.keys()) clusterAnime(cid2).forEach((a) => anime.add(a));
  const missing = [], review = [];
  if (!g.overrides.prefecture) review.push(`prefecture/city taken from the name of cluster ${cid}: check them`);
  const rec = {
    id: g.id, type: 'hotel', country: 'JP', status: g.status === 'verified' ? 'draft' : g.status, // a new hotel is verified only after the enrichment is reviewed
    sources: dedupeSources(g.srcs), verified_by: null, verified_on: null, updated: TODAY,
    ...(g.notes.length || g.extra.length ? { notes: [...g.notes, ...(g.extra.length ? [`Extra point: ${[...new Set(g.extra)].join('; ')}`] : [])].join(' ') } : {}),
    name_en: g.overrides.name_en || g.name, ...(g.overrides.name_jp || jp ? { name_jp: (g.overrides.name_jp || jp[0]).trim() } : {}),
    categories: g.overrides.categories ? list(g.overrides.categories) : [...cats], ...(g.overrides.styles_confirmed ? { styles_confirmed: list(g.overrides.styles_confirmed) } : {}),
    prefecture: g.overrides.prefecture || place.prefecture, city: g.overrides.city || place.city,
    lat: g.maps ? g.maps.lat : null, lng: g.maps ? g.maps.lng : null, coord_source: g.maps ? 'maps-link' : 'none',
    ...(g.overrides.agoda_id ? { agoda_hotel_id: g.overrides.agoda_id } : {}), ...(g.overrides.guest_rating ? { guest_rating: g.overrides.guest_rating } : {}), ...(g.overrides.agoda_link ? { booking: { booking_url: null, agoda_url: g.overrides.agoda_link, trip_url: null, hotels_url: null } } : {}),
    anime_ids: [...anime].sort(), listed_on_stay: false,
    ...g.flags, cluster_scores: [...g.scores.values()],
  };
  if (!rec.prefecture) missing.push('prefecture');
  if (!rec.city) missing.push('city');
  if (!rec.sources.length) missing.push('sources');
  return { rec, missing, review };
}
const dedupeSources = (s) => { const seen = new Set(); return s.filter((x) => (seen.has(x.url) ? false : seen.add(x.url))); };

// ------------------------------------------------------------------ run
const csv = parseCsv(fs.readFileSync(file, 'utf8'));
const REQ = {
  venue: ['id', 'name_en', 'kind', 'cluster_id', 'price_band', 'hours_note', 'reservation_needed', 'why_pick', 'map_url', 'source_urls', 'source_note'],
  ticket: ['id', 'target_type', 'title', 'official_url', 'sale_opens_rule', 'sells_out_risk', 'last_checked', 'source_urls', 'source_note'],
  transport: ['id', 'from_airport', 'to_area', 'mode', 'typical_minutes', 'cost_jpy_min', 'cost_jpy_max', 'howto_note', 'last_checked', 'source_urls', 'source_note'],
  event: ['id', 'name', 'kind', 'city', 'prefecture', 'recurrence', 'source_urls', 'source_note'],
  'hotel-fields': ['hotel_id', 'source_urls', 'source_note'],
  hotels: ['cluster_id', 'hotel', 'google_maps_link', 'source_urls', 'source_note'],
};
requireCols(csv.header, REQ[kind]);

// a row with more or fewer cells than the header almost always means a comma inside a cell that was not put in quotes
csv.rows = csv.rows.filter((r) => { if (r._ncols !== csv.header.length) { add('ERROR', r._row, '-', `${r._ncols} cells but the header has ${csv.header.length}: a comma inside a cell must be inside double quotes`); return false; } return true; });
const results = []; // { id, status, rec, folder, schema, missing?, review? }
const seenIds = new Set();
const rowsBefore = () => problems.filter((p) => p.level === 'ERROR').length;

if (kind === 'hotels') {
  for (const g of hotelCandidates(csv.rows)) {
    const rowNos = g.rows.map((r) => r._row);
    const before = problems.filter((p) => p.level === 'ERROR' && rowNos.includes(p.row)).length;
    if (before) continue;
    if (existingHotelIds.has(g.id)) {
      // existing hotel: only cluster_scores and the traveller flags are added, as a patch
      const p = { id: g.id, patch: { ...g.flags, ...(g.overrides.agoda_id ? { agoda_hotel_id: g.overrides.agoda_id } : {}) }, newSources: dedupeSources(g.srcs), cluster_scores: [...g.scores.values()] };
      results.push({ id: g.id, status: g.status, hotelPatch: p, folder: 'hotel_cluster_patches' });
    } else {
      const { rec, missing, review } = toNewHotel(g);
      results.push({ id: g.id, status: g.status, rec, folder: 'hotels', schema: 'hotel', missing, review });
    }
  }
} else {
  const conv = { venue: toVenue, ticket: toTicket, transport: toTransport, event: toEvent, 'hotel-fields': toHotelPatch }[kind];
  for (const r of csv.rows) {
    const before = rowsBefore();
    const out = conv(r);
    if (rowsBefore() > before) continue;
    if (seenIds.has(out.id)) { add('ERROR', r._row, 'id', `duplicate id "${out.id}" in this file`); continue; }
    seenIds.add(out.id);
    if (kind === 'hotel-fields') results.push({ id: out.id, status: out.status, hotelPatch: out, folder: 'hotel_patches' });
    else results.push(out);
  }
}

// schema check of every produced record (patches are checked after merging into the existing record)
const finalRecords = [];
for (const res of results) {
  const out = [];
  if (res.hotelPatch) {
    const baseFile = hotelFile(res.id);
    if (!fs.existsSync(baseFile)) { out.push('no such hotel record'); }
    else {
      const merged = applyHotelPatch(readJson(baseFile), res.hotelPatch, res.status);
      check(schemaOf('hotel'), merged, '$', out); res.merged = merged;
    }
  } else check(schemaOf(res.schema), res.rec, '$', out);
  const missing = res.missing || [];
  // a new hotel with a missing prefecture or city is expected to fail the schema: it is listed under "needs", not as an error
  const real = out.filter((m) => !(missing.includes('prefecture') && /\.prefecture/.test(m)) && !(missing.includes('city') && /\.city/.test(m)));
  if (real.length) { real.forEach((m) => add('ERROR', '-', res.id, m)); res.bad = true; } else finalRecords.push(res);
}

// write drafts (always) and records into the repo (only verified, only complete)
fs.mkdirSync(OUT, { recursive: true });
const written = [], inRepo = [], blocked = [];
for (const res of finalRecords) {
  const dir = path.join(OUT, res.folder); fs.mkdirSync(dir, { recursive: true });
  const draft = res.hotelPatch ? { id: res.id, status: res.status, patch: res.hotelPatch.patch, cluster_scores: res.hotelPatch.cluster_scores || undefined, add_sources: res.hotelPatch.newSources } : { ...res.rec, ...(res.missing?.length ? { _missing: res.missing } : {}), ...(res.review?.length ? { _review: res.review } : {}) };
  const dfile = path.join(dir, `${res.id}.json`);
  fs.writeFileSync(dfile, JSON.stringify(draft, null, 2) + '\n'); written.push(path.relative(process.cwd(), dfile));
  if (INTO && res.status === 'verified') {
    if (res.missing?.length) { blocked.push(`${res.id}: still needs ${res.missing.join(', ')}`); continue; }
    if (res.hotelPatch) { fs.writeFileSync(hotelFile(res.id), JSON.stringify(res.merged, null, 2) + '\n'); inRepo.push(`data/hotels/${res.id}.json (patched)`); }
    else {
      const dest = path.join(root, 'data', res.folder); fs.mkdirSync(dest, { recursive: true });
      const rec = { ...res.rec, status: 'verified', verified_by: VBY, verified_on: VON };
      if (res.schema === 'hotel') { /* a verified new hotel must also have no review notes: handled by the human who set verified */ }
      fs.writeFileSync(path.join(dest, `${res.id}.json`), JSON.stringify(rec, null, 2) + '\n'); inRepo.push(`data/${res.folder}/${res.id}.json`);
    }
  }
}

// report
const errs = problems.filter((p) => p.level === 'ERROR'), warns = problems.filter((p) => p.level === 'WARN');
const rep = path.join(OUT, `import-report-${kind}-${path.basename(file, '.csv')}.csv`);
fs.writeFileSync(rep, '﻿level,row,column,message\n' + problems.map((p) => [p.level, p.row, p.col, `"${String(p.msg).replace(/"/g, '""')}"`].join(',')).join('\n') + '\n');
console.log(`kind: ${kind} | rows read: ${csv.rows.length} | records ready: ${finalRecords.length} | ERROR: ${errs.length} | WARN: ${warns.length}`);
console.log(`drafts written to: ${OUT}`);
if (inRepo.length) console.log(`written into the repo (verified): ${inRepo.length}`);
blocked.forEach((b) => console.log(`NOT written into the repo: ${b}`));
const needs = finalRecords.filter((r) => r.missing?.length); if (needs.length) console.log(`new hotels that still need fields before they can be verified: ${needs.map((r) => `${r.id} (${r.missing.join(', ')})`).join('; ')}`);
errs.slice(0, 30).forEach((p) => console.log(`  ERROR row ${p.row} [${p.col}]: ${p.msg}`));
if (errs.length > 30) console.log(`  ... ${errs.length - 30} more in ${path.relative(process.cwd(), rep)}`);
console.log(`report: ${path.relative(process.cwd(), rep)}`);
if (INTO && inRepo.length) console.log('Next: node scripts/build-index.mjs --write && node scripts/validate-data.mjs');
process.exit(errs.length ? 1 : 0);
