#!/usr/bin/env node
// Builds data/index.json for the trip planner: every verified record, flattened and grouped so
// the planner can filter by anime, hotel category, interest, city and prefecture without reading
// the record files one by one.
//
// Reads:  data/anime/*.json, data/locations/*.json, data/hotels/*.json, data/events/*.json,
//         data/walk-times.json (optional: the walking times of the hotel <-> place pairs)
// Writes: data/index.json
//
// Only `verified` records go in. No dependencies (Node 18+).
// Usage: node scripts/build-index.mjs [--write]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'data');
const WRITE = process.argv.includes('--write');
const CHECK = process.argv.includes('--check');
const TODAY = new Date().toISOString().slice(0, 10);

const rd = (folder) => {
  const dir = path.join(dataDir, folder);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
};
const onlyVerified = (list) => list.filter((r) => r.status === 'verified');

const anime = onlyVerified(rd('anime'));
const locations = onlyVerified(rd('locations'));
const hotels = onlyVerified(rd('hotels'));
const events = onlyVerified(rd('events'));

const locById = new Map(locations.map((l) => [l.id, l]));
const hotelById = new Map(hotels.map((h) => [h.id, h]));
const animeById = new Map(anime.map((a) => [a.id, a]));

// walking times of the hotel <-> place pairs (written by the linking step)
let walk = new Map();
const walkFile = path.join(dataDir, 'walk-times.json');
if (fs.existsSync(walkFile)) {
  const j = JSON.parse(fs.readFileSync(walkFile, 'utf8'));
  for (const p of j.pairs || []) walk.set(`${p.hotel_id}|${p.location_id}`, p);
}

// cluster links (written by the linking step): hotel -> home / reachable clusters with distance and mode
let CL = { rules: { walk_max_minutes: Infinity }, clusters: [], hotels: {}, places: {} };
const clFile = path.join(dataDir, 'cluster-links.json');
if (fs.existsSync(clFile)) CL = JSON.parse(fs.readFileSync(clFile, 'utf8'));
const WALK_MAX = CL.rules.walk_max_minutes; // walking minutes are kept only for short links; longer ones go through the clusters
const clusterById = new Map(CL.clusters.map((c) => [c.id, c]));

const kmBetween = (a, b) => {
  const R = 6371, r = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

// ---------------------------------------------------------------- hotels
const hotelsOut = hotels.map((h) => {
  const places = (h.location_ids || []).map((x) => {
    const l = locById.get(x.id);
    const w = walk.get(`${h.id}|${x.id}`);
    return {
      id: x.id,
      name_en: l?.name_en || null,
      name_jp: l?.name_jp || null,
      place_type: l?.place_type || null,
      interests: l?.interests || [],
      anime_ids: l?.anime_ids || [],
      minutes_walk: x.minutes_walk,
      distance_km: w ? +(w.straight_m / 1000).toFixed(2) : null,
      walk_m: w ? w.walk_m : null,
      source: w ? w.source : 'estimate',
    };
  }).filter((p) => p.minutes_walk <= WALK_MAX).sort((a, b) => a.minutes_walk - b.minutes_walk);

  const links = CL.hotels[h.id] || [];
  // anime of the places of the clusters the guest can reach (home + reachable)
  const reachAnime = new Set();
  for (const l of links) for (const pid of clusterById.get(l.cluster_id)?.place_ids || []) for (const a of locById.get(pid)?.anime_ids || []) reachAnime.add(a);

  // the anime of the places around the hotel: what a guest can actually reach on foot
  const nearAnime = new Set();
  for (const p of places) for (const a of p.anime_ids) nearAnime.add(a);

  return {
    id: h.id,
    name_en: h.name_en,
    name_jp: h.name_jp || null,
    page: h.page || null,
    listed_on_stay: !!h.listed_on_stay,
    categories: h.categories || [],
    interests: h.interests || [],
    prefecture: h.prefecture,
    city: h.city,
    neighbourhood: h.neighbourhood || null,
    lat: h.lat,
    lng: h.lng,
    price_band: h.price_band,
    price_note: h.price_note || null,
    amenities: h.amenities || [],
    guest_rating: h.guest_rating || null,
    base_score: h.base_score || null,
    anime_ids: h.anime_ids || [],
    nearby_anime_ids: [...nearAnime].sort(),
    clusters: links,
    cluster_anime_ids: [...reachAnime].sort(),
    locations: places,
    booking: h.booking || null,
    ...(h.closed === true ? { closed: true } : {}),
  };
});

// ---------------------------------------------------------------- locations
const eventsByLocation = new Map();
for (const e of events) {
  const key = `${e.prefecture}/${e.city}`;
  if (!eventsByLocation.has(key)) eventsByLocation.set(key, []);
  eventsByLocation.get(key).push(e.id);
}

const locationsOut = locations.map((l) => {
  const near = (l.nearest_hotel_ids || []).filter((hid) => {
    const h = hotelById.get(hid);
    const inHotel = (h?.location_ids || []).find((x) => x.id === l.id);
    const w = walk.get(`${hid}|${l.id}`);
    const m = inHotel ? inHotel.minutes_walk : w ? w.minutes_walk : null;
    return m !== null && m <= WALK_MAX;
  }).map((hid) => {
    const h = hotelById.get(hid);
    const w = walk.get(`${hid}|${l.id}`);
    const inHotel = (h?.location_ids || []).find((x) => x.id === l.id);
    return {
      id: hid,
      name_en: h?.name_en || null,
      name_jp: h?.name_jp || null,
      categories: h?.categories || [],
      price_band: h?.price_band || null,
      guest_rating: h?.guest_rating ? { score: h.guest_rating.score, reviews: h.guest_rating.reviews, platform: h.guest_rating.platform } : null,
      minutes_walk: inHotel ? inHotel.minutes_walk : w ? w.minutes_walk : null,
      distance_km: h && typeof h.lat === 'number' ? +kmBetween(h, l).toFixed(2) : null,
      source: inHotel ? 'linked' : w ? w.source : 'estimate',
    };
  });
  const animeIds = new Set(l.anime_ids || []);
  for (const h of near) for (const a of hotelById.get(h.id)?.anime_ids || []) animeIds.add(a);
  return {
    id: l.id,
    name_en: l.name_en,
    name_jp: l.name_jp || null,
    place_type: l.place_type,
    prefecture: l.prefecture,
    city: l.city,
    lat: l.lat,
    lng: l.lng,
    interests: l.interests || [],
    anime_ids: [...animeIds].sort(),
    match_confidence: l.match_confidence || null,
    visit_minutes: l.visit_minutes ?? null,
    free_entry: l.free_entry ?? null,
    how_to_get_there: l.how_to_get_there || null,
    hotels: near,
    hotel_count: near.length,
    cluster_ids: (CL.places[l.id] || []),
    cluster_hotel_count: new Set((CL.places[l.id] || []).flatMap((cid) => { const c = clusterById.get(cid); return c ? [...c.home_hotels, ...c.reachable_hotels].map((x) => x.hotel_id) : []; })).size,
    events: eventsByLocation.get(`${l.prefecture}/${l.city}`) || [],
  };
});

// ---------------------------------------------------------------- anime
const animeOut = anime.map((a) => {
  const locIds = a.location_ids || [];
  const hotelIds = new Set();
  for (const lid of locIds) {
    const l = locById.get(lid);
    if (!l) continue;
    for (const hid of l.nearest_hotel_ids || []) hotelIds.add(hid);
    for (const cid of CL.places[lid] || []) { const c = clusterById.get(cid); if (c) for (const x of [...c.home_hotels, ...c.reachable_hotels]) hotelIds.add(x.hotel_id); }
  }
  return {
    id: a.id,
    title_en: a.title_en,
    title_jp: a.title_jp || null,
    year: a.year ?? null,
    studio: a.studio || null,
    kind: a.kind || null,
    popularity_tier: a.popularity_tier ?? null,
    pilgrimage_value: a.pilgrimage_value ?? null,
    regions: a.regions || [],
    traditional_culture_tie: !!a.traditional_culture_tie,
    location_ids: locIds,
    hotel_ids: [...hotelIds].sort(),
    event_ids: events.filter((e) => (e.anime_ids || []).includes(a.id)).map((e) => e.id),
  };
});

// ---------------------------------------------------------------- events
const eventsOut = events.map((e) => ({
  id: e.id,
  name: e.name,
  kind: e.kind,
  anime_ids: e.anime_ids || [],
  city: e.city,
  prefecture: e.prefecture,
  venue: e.venue || null,
  lat: e.lat ?? null,
  lng: e.lng ?? null,
  recurrence: e.recurrence || null,
  start: e.start || null,
  end: e.end || null,
  typical_month: e.typical_month ?? null,
  official_url: e.official_url || null,
  ticket_url: e.ticket_url || null,
  confirmed_for_year: e.confirmed_for_year ?? null,
}));

// ---------------------------------------------------------------- filter lists
const countBy = (list, keyOf) => {
  const m = new Map();
  for (const item of list) for (const k of keyOf(item)) m.set(k, (m.get(k) || 0) + 1);
  return m;
};
const cities = new Map();
const addCity = (pref, city, add) => {
  const k = `${pref}/${city}`;
  if (!cities.has(k)) cities.set(k, { id: k, prefecture: pref, city, hotel_ids: [], location_ids: [], event_ids: [], anime_ids: new Set() });
  const c = cities.get(k);
  add(c);
};
for (const h of hotelsOut) addCity(h.prefecture, h.city, (c) => c.hotel_ids.push(h.id));
for (const l of locationsOut) addCity(l.prefecture, l.city, (c) => {
  c.location_ids.push(l.id);
  for (const a of l.anime_ids) c.anime_ids.add(a);
});
for (const e of eventsOut) addCity(e.prefecture, e.city, (c) => c.event_ids.push(e.id));

const cityList = [...cities.values()].map((c) => ({
  id: c.id,
  prefecture: c.prefecture,
  city: c.city,
  hotel_count: c.hotel_ids.length,
  location_count: c.location_ids.length,
  event_count: c.event_ids.length,
  anime_ids: [...c.anime_ids].sort(),
  hotel_ids: c.hotel_ids.sort(),
})).sort((a, b) => b.hotel_count + b.location_count - (a.hotel_count + a.location_count) || a.id.localeCompare(b.id));

const index = {
  generated_on: TODAY,
  generator: 'scripts/build-index.mjs',
  note: 'Only verified records. The planner reads this file; it never reads data/*.json at runtime.',
  counts: {
    anime: animeOut.length,
    locations: locationsOut.length,
    hotels: hotelsOut.length,
    events: eventsOut.length,
    walk_pairs: walk.size,
    clusters: CL.clusters.length,
  },
  filters: {
    anime: animeOut.map((a) => ({ id: a.id, title_en: a.title_en, title_jp: a.title_jp, location_count: a.location_ids.length, hotel_count: a.hotel_ids.length, event_count: a.event_ids.length })),
    hotel_categories: [...countBy(hotelsOut, (h) => h.categories)].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
    hotel_interests: [...countBy(hotelsOut, (h) => h.interests)].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
    location_interests: [...countBy(locationsOut, (l) => l.interests)].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
    price_bands: [...countBy(hotelsOut, (h) => [h.price_band])].map(([id, count]) => ({ id, count })).sort((a, b) => a.id.localeCompare(b.id)),
    prefectures: [...countBy([...hotelsOut, ...locationsOut], (x) => [x.prefecture])].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
    cities: cityList.map((c) => ({ id: c.id, prefecture: c.prefecture, city: c.city, hotel_count: c.hotel_count, location_count: c.location_count, event_count: c.event_count })),
  },
  rules: { cluster_links: CL.rules },
  clusters: CL.clusters,
  anime: animeOut,
  locations: locationsOut,
  hotels: hotelsOut,
  events: eventsOut,
};

const outFile = path.join(dataDir, 'index.json');
const text = JSON.stringify(index, null, 1) + '\n';
if (WRITE) fs.writeFileSync(outFile, text);
console.log(`anime ${index.counts.anime} | locations ${index.counts.locations} | hotels ${index.counts.hotels} | events ${index.counts.events} | walk pairs ${index.counts.walk_pairs}`);
console.log(`cities: ${cityList.length} | hotel categories: ${index.filters.hotel_categories.length} | interests: ${index.filters.location_interests.length}`);
console.log(`index.json: ${(text.length / 1024).toFixed(1)} kB`);
if (CHECK) {
  // the index must match the records; the date of the build is the only thing that may differ
  if (!fs.existsSync(outFile)) { console.error('data/index.json does not exist - run: node scripts/build-index.mjs --write'); process.exit(1); }
  const old = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  const clean = (o) => { const c = { ...o }; delete c.generated_on; return JSON.stringify(c); };
  if (clean(old) !== clean(index)) { console.error('data/index.json is out of date - run: node scripts/build-index.mjs --write'); process.exit(1); }
  console.log('data/index.json is up to date');
} else {
  console.log(WRITE ? `written to ${outFile}` : 'dry run: nothing written (use --write)');
}
