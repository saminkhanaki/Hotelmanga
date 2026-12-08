// Hotel ranking for the planner. Pure functions, no I/O. Rules: Part-4 hotel bank (Samin, 2026-12-08).
//
// A hotel can sit in several clusters (many-to-many). Everything that depends on the anime is stored
// per (hotel, cluster) on hotel.clusters[]:
//   mood_user    0-10 or null   Samin's feel score for THIS cluster's anime
//   mood_claude  0-10 or null   Claude's score for the same thing
//   extra_points 0-9            sum of the 1-4 point bonuses for other categories
//   extra_direct true/false     direct filming location / inspiration for the cluster's anime (counts as 10)
// The planner never reads one fixed mood per hotel; it reads the entry of the cluster that matches the anime.

export const WEIGHTS = { base: 0.5, mood: 0.3, extra: 0.2 }; // sum 1; tune in one place

/** Final mood = average of both scores; the one that exists if only one does; null if none. */
export function moodOf(link) {
  const u = link.mood_user, c = link.mood_claude;
  if (u != null && c != null) return (u + c) / 2;
  return u ?? c ?? null;
}

/** 0-10. Direct location / inspiration = 10, otherwise the category sum capped at 9. */
export function extraOf(link) {
  if (link.extra_direct) return 10;
  return Math.min(9, link.extra_points ?? 0);
}

/** Clusters of an anime: the cluster ids whose anime list contains it. */
export function clustersForAnime(index, animeId) {
  const placeAnime = new Map(index.locations.map((l) => [l.id, l.anime_ids ?? []]));
  return index.clusters
    .filter((c) => (c.anime_ids ?? (c.place_ids ?? []).flatMap((p) => placeAnime.get(p) ?? [])).includes(animeId))
    .map((c) => c.id);
}

// Hard filters. Return false = hotel is never shown, whatever its score.
// needs = { adults, child_ages: [..], pets: bool, group: 'mixed'|'women'|'men', maxPriceBand, minPriceBand }
// Hotel tags (filled by hand, never guessed; null = unknown): pet_friendly, allows_children,
// is_capsule, gender_policy ('mixed'|'women-only'|'men-only').
// Rule: a child of age 3 or less can usually share the parents' twin room (no extra bed needed).
export const FREE_CHILD_AGE = 3;
export function bedsNeeded(needs) {
  const kids = (needs.child_ages ?? []).filter((a) => a > FREE_CHILD_AGE).length;
  return (needs.adults ?? 1) + kids;
}
export function passesFilters(hotel, needs = {}) {
  const cats = hotel.categories ?? [];
  const capsule = hotel.is_capsule ?? (cats.includes('capsule-cyberpunk') || cats.includes('manga-kissa'));
  const hasKids = (needs.child_ages ?? []).length > 0;
  if (hasKids && (capsule || hotel.allows_children === false)) return false;
  if (needs.pets && hotel.pet_friendly !== true) return false; // unknown counts as no
  const gp = hotel.gender_policy ?? 'mixed';
  if (gp === 'women-only' && needs.group !== 'women') return false;
  if (gp === 'men-only' && needs.group !== 'men') return false;
  if (needs.maxPriceBand && bandRank(hotel.price_band) > bandRank(needs.maxPriceBand)) return false;
  if (needs.minPriceBand && bandRank(hotel.price_band) < bandRank(needs.minPriceBand)) return false;
  return true;
}
const BANDS = ['budget', 'mid', 'premium', 'luxury'];
const bandRank = (b) => BANDS.indexOf(b);

/**
 * Rank hotels for one anime. `preference` is the second round: {price:'cheaper'|'luxury'} etc.
 * Returns [{hotel, cluster_id, score, parts}] best first, one row per hotel (its best matching cluster).
 */
export function rankHotels(index, animeId, needs = {}, preference = null, limit = 5, exclude = []) {
  const wanted = new Set(clustersForAnime(index, animeId));
  const out = [];
  for (const h of index.hotels) {
    if (exclude.includes(h.id) || !passesFilters(h, needs)) continue;
    let best = null;
    for (const l of h.clusters ?? []) {
      if (!wanted.has(l.cluster_id) || l.role !== 'home') continue;
      const mood = moodOf(l);
      if (mood == null) continue; // not scored for this anime yet
      const base = Math.min(100, h.base_score?.total ?? 0);
      const extra = extraOf(l);
      let score = WEIGHTS.base * base + WEIGHTS.mood * mood * 10 + WEIGHTS.extra * extra * 10;
      if (preference) score += preferenceBonus(h, preference);
      const row = { hotel: h, cluster_id: l.cluster_id, score: Math.round(score * 10) / 10, parts: { base, mood, extra } };
      if (!best || row.score > best.score) best = row;
    }
    if (best) out.push(best);
  }
  out.sort((a, b) => b.score - a.score || b.parts.extra - a.parts.extra);
  return out.slice(0, limit);
}

/** Second round, after the user rejected the first list and said which kind of hotel they want. */
export function preferenceBonus(h, pref) {
  const r = bandRank(h.price_band);
  if (pref.price === 'cheaper') return (3 - r) * 8;       // budget +24 ... luxury 0
  if (pref.price === 'luxury' || pref.stars === 5) return r * 8; // luxury +24
  if (pref.category && (h.categories ?? []).includes(pref.category)) return 20;
  return 0;
}
