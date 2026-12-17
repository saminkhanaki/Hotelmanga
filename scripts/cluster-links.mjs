#!/usr/bin/env node
// Part 2-m6, cluster-level links (Samin 2026-12-05).
// Every hotel gets: home clusters (inside the normal limit of the cluster) and reachable clusters
// (farther than that, but inside the reach limit: urban 24 km road, non-urban 100 km), each with the
// road-equivalent distance to the cluster CENTRE and a mode (walk_transit | car_taxi).
// All numbers come from hotel-rules.json (through hotel-rules.mjs). Nothing is copied by hand.
//
// Writes data/cluster-links.json (read by scripts/build-index.mjs).
// Usage: node m6-cluster-links.mjs [--write]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES, roadKm, limitOfArea, reachLimitRoadKm, linkMode, walkMaxMinutes, CLUSTER_LINKS } from './lib/hotel-rules.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HERE, '..');
const WRITE = process.argv.includes('--write');
const rd = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))) : []);
const km = (a, b) => {
  const R = 6371, r = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
// the cluster list (centre, area, places) is read from the current data/index.json
const clustersRaw = JSON.parse(fs.readFileSync(path.join(SITE, 'data', 'index.json'), 'utf8')).clusters;
const clusters = clustersRaw.map((c) => ({ cluster_id: c.id, name: c.name, area: c.area || 'urban', wave: c.wave, centre: c.centre, target_ids: c.place_ids }));
const hotels = rd(path.join(SITE, 'data', 'hotels')).filter((h) => h.status === 'verified');
const locations = rd(path.join(SITE, 'data', 'locations')).filter((l) => l.status === 'verified');

const homeLimit = (c) => limitOfArea(c.area);
const reachLimit = (c) => reachLimitRoadKm(c.area);
const r1 = (x) => +x.toFixed(1);

// ------------------------------------------------------------ hotel -> clusters
const hotelLinks = {};
for (const h of hotels) {
  const list = [];
  for (const c of clusters) {
    const straight = km(h, c.centre);
    const road = roadKm(straight, homeLimit(c));
    const role = road <= homeLimit(c) ? 'home' : road <= reachLimit(c) ? 'reachable' : null;
    if (role) list.push({ cluster_id: c.cluster_id, role, distance_km: r1(road), mode: linkMode(c.area) });
  }
  list.sort((a, b) => (a.role === b.role ? a.distance_km - b.distance_km : a.role === 'home' ? -1 : 1));
  hotelLinks[h.id] = list;
}

// ------------------------------------------------------------ place -> clusters (targets first, else nearest centre within home limit)
const placeCluster = {};
const byTarget = new Map();
for (const c of clusters) for (const t of c.target_ids || []) { if (!byTarget.has(t)) byTarget.set(t, []); byTarget.get(t).push(c.cluster_id); }
let placeByTarget = 0, placeByDistance = 0;
for (const l of locations) {
  let ids = byTarget.get(l.id);
  if (ids) placeByTarget++;
  else {
    let best = null;
    for (const c of clusters) {
      const road = roadKm(km(l, c.centre), homeLimit(c));
      if (road <= homeLimit(c) && (!best || road < best.road)) best = { id: c.cluster_id, road };
    }
    if (best) { ids = [best.id]; placeByDistance++; }
  }
  placeCluster[l.id] = ids || [];
}

// ------------------------------------------------------------ short walk links that stay (<= walk_max_minutes)
const shortWalk = { hotels: new Map(), places: new Map() };
for (const h of hotels) for (const x of h.location_ids || []) {
  if (x.minutes_walk <= walkMaxMinutes) {
    if (!shortWalk.hotels.has(h.id)) shortWalk.hotels.set(h.id, new Set());
    shortWalk.hotels.get(h.id).add(x.id);
    if (!shortWalk.places.has(x.id)) shortWalk.places.set(x.id, new Set());
    shortWalk.places.get(x.id).add(h.id);
  }
}

// ------------------------------------------------------------ clusters out + summary
const clustersOut = clusters.map((c) => {
  const home = [], reachable = [];
  for (const h of hotels) {
    const l = hotelLinks[h.id].find((x) => x.cluster_id === c.cluster_id);
    if (!l) continue;
    (l.role === 'home' ? home : reachable).push({ hotel_id: h.id, distance_km: l.distance_km });
  }
  home.sort((a, b) => a.distance_km - b.distance_km); reachable.sort((a, b) => a.distance_km - b.distance_km);
  return {
    id: c.cluster_id, name: c.name, area: c.area, wave: c.wave, centre: c.centre,
    mode: linkMode(c.area), home_limit_road_km: homeLimit(c), reach_limit_road_km: reachLimit(c),
    place_ids: locations.filter((l) => placeCluster[l.id].includes(c.cluster_id)).map((l) => l.id),
    home_hotels: home, reachable_hotels: reachable,
  };
}).filter((c) => c.place_ids.length || c.home_hotels.length || c.reachable_hotels.length);

const cOut = new Map(clustersOut.map((c) => [c.id, c]));
const hotelNoLink = hotels.filter((h) => !hotelLinks[h.id].length && !(shortWalk.hotels.get(h.id)?.size)).map((h) => h.id);
const hotelNoCluster = hotels.filter((h) => !hotelLinks[h.id].length).map((h) => h.id);
const viaCluster = (l) => placeCluster[l.id].some((cid) => { const c = cOut.get(cid); return c && (c.home_hotels.length || c.reachable_hotels.length); });
const placeNoHotel = locations.filter((l) => !viaCluster(l) && !(shortWalk.places.get(l.id)?.size)).map((l) => l.id);
const placeNoCluster = locations.filter((l) => !placeCluster[l.id].length).map((l) => l.id);
const placeNoHotelViaCluster = locations.filter((l) => !viaCluster(l)).map((l) => l.id);

const out = {
  generated_on: new Date().toISOString().slice(0, 10),
  generator: 'scripts/cluster-links.mjs',
  note: 'Hotel <-> cluster links. distance_km = road-equivalent distance from the hotel to the cluster CENTRE (straight x road factor of the cluster area). mode: walk_transit (urban) or car_taxi (non-urban). Source of the numbers: hotel-rules.json (cluster_links).',
  rules: { reach_limit_road_km: CLUSTER_LINKS.reach_limit_road_km, mode: CLUSTER_LINKS.mode, walk_max_minutes: walkMaxMinutes, home_limit_road_km: RULES.distance.limit_road_km, road_factor: RULES.distance.road_factor },
  clusters: clustersOut,
  hotels: hotelLinks,
  places: placeCluster,
};
const summary = {
  hotels: hotels.length, places: locations.length, clusters_used: clustersOut.length,
  hotels_with_home: hotels.filter((h) => hotelLinks[h.id].some((x) => x.role === 'home')).length,
  hotels_only_reachable: hotels.filter((h) => hotelLinks[h.id].length && !hotelLinks[h.id].some((x) => x.role === 'home')).length,
  hotels_no_cluster: hotelNoCluster, hotels_no_link_at_all: hotelNoLink,
  places_by_target: placeByTarget, places_by_distance: placeByDistance, places_no_cluster: placeNoCluster,
  places_no_hotel_via_cluster: placeNoHotelViaCluster.length, places_no_hotel_at_all: placeNoHotel,
  avg_reachable_per_hotel: +(hotels.reduce((s, h) => s + hotelLinks[h.id].filter((x) => x.role === 'reachable').length, 0) / hotels.length).toFixed(2),
};
console.log(JSON.stringify(summary, null, 1));
if (WRITE) {
  fs.writeFileSync(path.join(SITE, 'data', 'cluster-links.json'), JSON.stringify(out, null, 1) + '\n');
  console.log('written');
}
