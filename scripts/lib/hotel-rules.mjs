// Single source of the hotel rules: hotel-rules.json (Samin 2026-12-05). Import this, never copy the numbers.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const RULES = JSON.parse(fs.readFileSync(path.join(HERE, "hotel-rules.json"), 'utf8'));
const R = RULES;
const LIM = R.distance.limit_road_km;
/** road factor of the area type of a cluster, from its road limit: the rural limit means rural (factor 1.0), otherwise urban (1.5) */
export const factorFor = (limitRoad = LIM.urban) => (limitRoad >= LIM.rural ? R.distance.road_factor.rural : R.distance.road_factor.urban);
/** road limit (km) of a cluster: 70 for a rural cluster (search radius >= 70), else 12 */
export const limitRoadKm = (searchRadiusKm) => (searchRadiusKm >= LIM.rural ? LIM.rural : LIM.urban);
export const roadKm = (straightKm, limitRoad = LIM.urban) => straightKm * factorFor(limitRoad);
/** straight-line radius (km) that matches a road limit */
export const straightLimitKm = (limitRoad) => limitRoad / factorFor(limitRoad);
export const withinRoadLimit = (straightKm, limitRoad) => roadKm(straightKm, limitRoad) <= limitRoad;
const BIG4 = new RegExp(R.weights.big4_city_regex, 'i');
export const dWeight = (h) => (h.prefecture === R.weights.tokyo_prefecture || /tokyo|東京/i.test(h.prefecture || '') ? R.weights.D.tokyo : BIG4.test(`${h.city || ''}`) ? R.weights.D.big4 : R.weights.D.other);
export const weightsFor = (h) => {
  const D = dWeight(h), base = R.weights.base_other, f = (100 - D) / (100 - R.weights.D.other);
  return { D, C: base.C * f, A: base.A * f, R: base.R * f, F: R.weights.F_max, tier: D === R.weights.D.tokyo ? 'tokyo' : D === R.weights.D.big4 ? 'big4' : 'other' };
};
export const dFraction = (straightKm, limitRoad) => Math.max(0, 1 - roadKm(straightKm, limitRoad) / limitRoad);
export const rawPoint = (straightM, limitRoad = LIM.urban) => { const road = roadKm(straightM / 1000, limitRoad), c = R.C; return road <= c.full_road_km ? 1 : Math.max(0, 1 - (road - c.full_road_km) / (c.zero_road_km - c.full_road_km)); };
export const cScore = (sum, w) => w.C * Math.min(1, sum / R.C.reference_sum);
export const confFactor = (n) => { const c = R.R.confidence; return n >= c.full_reviews ? 1 : n <= c.min_reviews ? c.min_factor : c.min_factor + (1 - c.min_factor) * Math.log(n / c.min_reviews) / Math.log(c.full_reviews / c.min_reviews); };
export const rawRating = (score) => Math.max(0, Math.min(1, (score - R.R.zero_score) / (R.R.full_score - R.R.zero_score)));
export const rScore = (gr, w) => (gr ? w.R * confFactor(gr.reviews) * rawRating(gr.score) : R.R.unrated);
/** gate exceptions waived by Samin (hotel-rules.json) */
export const gateExceptions = (id) => (R.gate.exceptions || []).filter((e) => e.id === id).map((e) => e.waived);
/** minimum number of reviews for the platform the rating comes from (Google 30, Agoda 15, other platforms: _default) */
export const minReviewsFor = (platform) => { const m = R.gate.min_reviews_by_source; return Object.prototype.hasOwnProperty.call(m, platform) && platform !== '_note' ? m[platform] : m._default; };
export const passesGate = (h) => { const g = h.guest_rating; if (!g || !(g.score > 0) || !(g.reviews > 0)) return false; // a hotel with no rating or no review count never passes (Samin 2026-12-17)
   const w = gateExceptions(h.id); return g.score >= R.gate.min_guest_score && (g.reviews >= minReviewsFor(g.platform) || w.includes('min_reviews')); };
/** 'urban' or 'non-urban' from the explicit city list in hotel-rules.json; key = 'Prefecture / City' */
export const areaOfCity = (pref, city) => (R.area.urban_cities.includes(`${pref} / ${city}`) ? 'urban' : 'non-urban');
export const limitOfArea = (area) => (area === 'urban' ? LIM.urban : LIM.rural);
// ---- cluster links (hotel -> centre of another cluster), Samin 2026-12-05
const CL = R.cluster_links;
/** reach limit (road km) of a cluster of the given area ('urban' | 'non-urban') */
export const reachLimitRoadKm = (area) => CL.reach_limit_road_km[area === 'urban' ? 'urban' : 'non-urban'];
/** mode of travel to a cluster centre: walk_transit (urban) or car_taxi (non-urban) */
export const linkMode = (area) => CL.mode[area === 'urban' ? 'urban' : 'non-urban'];
export const walkMaxMinutes = CL.walk_max_minutes;
export const CLUSTER_LINKS = CL;
