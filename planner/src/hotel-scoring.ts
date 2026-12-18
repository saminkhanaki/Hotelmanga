// Hotel scoring (Part 4-m15). Total = 40% base + 60% relative, hard filters first, live API prices.
// Pure functions: no network. Live prices come in as a plain map (hotel id -> JPY per night, from the Agoda connector).
import type { Brief, Stay, Warning } from '../../packages/contract/src/index.ts';
import type { Cluster, Place } from './types.ts';
import type { StayHotel } from './stays.ts';
import { passesTravellerRules, qualityClassOf } from './stays.ts';
import { haversineKm } from './geo.ts';
import {
  TOTAL_SPLIT, RELATIVE_WEIGHTS, STYLE_POINTS, ANIME_DIRECT, ANIME_EXTRA_MAX, OVER_CAP_MAX, OVER_CAP_STRONG, BASE_SCORE_MAX,
  QUALITY_CLASS_POINTS, NEEDS_POINTS, STATION_CLOSE_MIN, STATION_MID_MIN, NEIGHBOUR_MAX_KM, NEIGHBOUR_MAX_CLUSTERS,
} from './hotel-weights.ts';
import type { RelativePart } from './hotel-weights.ts';

/** Bank fields on top of StayHotel that scoring reads. All optional: empty means unknown, never guessed. */
export interface ScoredHotel extends StayHotel {
  styles_confirmed?: string[] | null;
  amenities?: string[] | null;
  station_walk_min?: number | null;
  luggage_note?: string | null;
  guest_rating?: { platform?: string; score?: number | null; reviews?: number | null } | null;
  planner_eligible?: boolean;
}

/** Hotel id -> live price for one night, JPY. A hotel with no entry has no live price (full, closed or a technical problem). */
export type LivePrices = Record<string, number | null | undefined>;

export interface ScoreContext {
  brief: Brief;
  stay: Stay;
  /** clusters of the base this stay belongs to */
  clusterIds: string[];
  /** live price per night; null = no live prices at all (transitional callers only) */
  live: LivePrices | null;
  /** days each chosen anime has in the plan (weights the anime part). Empty = no anime chosen, part dropped. */
  animeDays: Record<string, number>;
  /** cluster id -> anime ids that have places in it */
  clusterAnime: Record<string, string[]>;
}

export interface ScoreParts { price: number | null; value: number | null; anime: number | null; style: number; needs: number }
export interface Scored {
  hotel: ScoredHotel;
  price_jpy: number | null;
  /** 0 = within cap, else share above the cap (0.1 = 10% over) */
  over_cap: number;
  base: number; relative: number; total: number;
  parts: ScoreParts;
  /** the weights actually used after dropping unknown parts and renormalising to 100 */
  weights: Partial<Record<RelativePart, number>>;
  warnings: Warning[];
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

// ---------------------------------------------------------------- the parts
export function baseScoreOf(h: ScoredHotel): number {
  const s = h.base_score;
  if (!s) return 0; // unknown base score counts as 0; the bank importer fills base_score for every hotel
  const t = typeof s.total === 'number' ? s.total : Object.entries(s).reduce((a, [k, v]) => a + (k !== 'total' && typeof v === 'number' ? v : 0), 0);
  return clamp(t, 0, BASE_SCORE_MAX) * (100 / BASE_SCORE_MAX);
}

/** Share above the cap: 0 when at or under it (or no cap). */
export function overCapShare(price: number | null, cap: number | null): number {
  if (price == null || cap == null || cap <= 0 || price <= cap) return 0;
  return (price - cap) / cap;
}
/** 100 up to the cap, linear to 0 at +25%; cheaper gets no extra. No cap: 100. Null when there is no price. */
export function priceScore(price: number | null, cap: number | null): number | null {
  if (price == null) return null;
  if (cap == null || cap <= 0) return 100;
  return clamp(100 * (1 - overCapShare(price, cap) / OVER_CAP_MAX), 0, 100);
}

/** Style fit for the night's style: confirmed 100, category only 70, otherwise null (excluded by the caller). */
export function styleScore(h: ScoredHotel, category: string): number | null {
  if (Array.isArray(h.styles_confirmed) && h.styles_confirmed.includes(category)) return STYLE_POINTS.confirmed;
  if (h.categories.includes(category)) return STYLE_POINTS.category_only;
  return null;
}

/** Anime relevance 0..100: per chosen anime the best cluster of this hotel that has places of it (10 if direct, else 0..9), weighted by days. */
export function animeScore(h: ScoredHotel, animeDays: Record<string, number>, clusterAnime: Record<string, string[]>): number | null {
  const entries = Object.entries(animeDays).filter(([, d]) => d > 0);
  if (!entries.length) return null;
  const totalDays = entries.reduce((s, [, d]) => s + d, 0);
  let acc = 0;
  for (const [anime, days] of entries) {
    let best = 0;
    for (const c of h.clusters) {
      if (!(clusterAnime[c.cluster_id] || []).includes(anime)) continue;
      const v = c.extra_direct ? ANIME_DIRECT : clamp(c.extra_points ?? 0, 0, ANIME_EXTRA_MAX);
      if (v > best) best = v;
    }
    acc += (best / ANIME_DIRECT) * days;
  }
  return (100 * acc) / totalDays;
}

/** Needs 0..100 from breakfast, station distance, luggage storage and fit for the party. Unknown fields give no points. */
export function needsScore(h: ScoredHotel, b: Brief): number {
  const N = NEEDS_POINTS;
  let pts = 0;
  if ((h.amenities || []).some((a) => /breakfast/i.test(a))) pts += N.breakfast;
  const w = h.station_walk_min;
  if (typeof w === 'number') pts += w <= STATION_CLOSE_MIN ? N.station_close : w <= STATION_MID_MIN ? N.station_mid : 0;
  if (h.luggage_note) pts += N.luggage;
  const t = b.travellers;
  const special = t.child_ages.length > 0 || t.pet || (t.women > 0 && t.men === 0);
  const fits = (t.child_ages.length === 0 || h.allows_children === true) && (!t.pet || h.pet_friendly === true) && (!(t.women > 0 && t.men === 0) || h.gender_policy === 'women-only');
  // a party with no special need gets the guest-fit points for free: nothing to fit
  if (!special || fits) pts += N.guest_fit;
  return clamp((pts / (N.breakfast + N.station_close + N.luggage + N.guest_fit)) * 100, 0, 100);
}

/** Quality index 0..100 for the value part: mean of quality class points, guest rating (x10, max 10) and base score. */
export function qualityIndex(h: ScoredHotel): number {
  const parts: number[] = [];
  const q = qualityClassOf(h);
  if (q) parts.push(QUALITY_CLASS_POINTS[q]);
  const g = h.guest_rating?.score;
  if (typeof g === 'number') parts.push(clamp(g * 10, 0, 100));
  parts.push(baseScoreOf(h));
  return parts.reduce((a, v) => a + v, 0) / parts.length;
}

/** Value for money among the given hotels of one night and cluster: quality / price, best = 100. Needs a live price on every entry. */
export function valueScores(entries: { id: string; quality: number; price: number }[]): Map<string, number> {
  const raw = entries.map((e) => ({ id: e.id, v: e.price > 0 ? e.quality / e.price : 0 }));
  const best = Math.max(0, ...raw.map((r) => r.v));
  return new Map(raw.map((r) => [r.id, best > 0 ? (100 * r.v) / best : 0]));
}

// ---------------------------------------------------------------- hard filters and scoring
export type ExcludeReason = 'closed' | 'not_eligible' | 'wrong_cluster' | 'traveller_rule' | 'style' | 'no_live_price' | 'over_cap_limit';

/** Hard filters, in a fixed order. Returns null when the hotel passes. */
export function hardFilter(h: ScoredHotel, ctx: ScoreContext, clusterIds: string[]): { reason: ExcludeReason; warnings: Warning['code'][] } | { reason: null; warnings: Warning['code'][] } {
  if (h.closed) return { reason: 'closed', warnings: [] };
  if (h.planner_eligible === false) return { reason: 'not_eligible', warnings: [] };
  if (!h.clusters.some((c) => clusterIds.includes(c.cluster_id))) return { reason: 'wrong_cluster', warnings: [] };
  const rule = passesTravellerRules(h, ctx.brief); // children, pets, gender policy
  if (!rule.ok) return { reason: 'traveller_rule', warnings: rule.warnings };
  if (styleScore(h, ctx.stay.category) == null) return { reason: 'style', warnings: [] };
  if (ctx.live) {
    const p = ctx.live[h.id];
    if (typeof p !== 'number' || !(p > 0)) return { reason: 'no_live_price', warnings: rule.warnings }; // no price = probably full or closed: never offered
    if (overCapShare(p, ctx.brief.nightly_cap_jpy) > OVER_CAP_MAX + 1e-9) return { reason: 'over_cap_limit', warnings: rule.warnings };
  }
  return { reason: null, warnings: rule.warnings };
}

/**
 * Score every hotel that passes the hard filters. Parts without data are dropped and the other weights renormalise to 100:
 *  - value is dropped unless every hotel in the set has a quality_class (empty = unknown, today's state);
 *  - anime is dropped when the user chose no anime; price is dropped when there are no live prices (transitional).
 */
export function scoreHotels(hotels: ScoredHotel[], ctx: ScoreContext, clusterIds: string[] = ctx.clusterIds): Scored[] {
  const passed: { h: ScoredHotel; warnings: Warning['code'][] }[] = [];
  for (const h of hotels) {
    const f = hardFilter(h, ctx, clusterIds);
    if (f.reason === null) passed.push({ h, warnings: f.warnings });
  }
  const cap = ctx.brief.nightly_cap_jpy;
  const priceOf = (h: ScoredHotel) => (ctx.live ? (ctx.live[h.id] as number) : null);
  const valueActive = !!ctx.live && passed.length > 0 && passed.every((p) => qualityClassOf(p.h) != null);
  const values = valueActive ? valueScores(passed.map((p) => ({ id: p.h.id, quality: qualityIndex(p.h), price: priceOf(p.h)! }))) : new Map<string, number>();

  return passed.map(({ h, warnings }) => {
    const price = priceOf(h);
    const parts: ScoreParts = {
      price: priceScore(price, cap), value: valueActive ? values.get(h.id) ?? 0 : null,
      anime: animeScore(h, ctx.animeDays, ctx.clusterAnime), style: styleScore(h, ctx.stay.category)!, needs: needsScore(h, ctx.brief),
    };
    const active = (Object.keys(RELATIVE_WEIGHTS) as RelativePart[]).filter((k) => parts[k] != null);
    const sum = active.reduce((s, k) => s + RELATIVE_WEIGHTS[k], 0);
    const weights: Partial<Record<RelativePart, number>> = {};
    let relative = 0;
    for (const k of active) { weights[k] = r3((RELATIVE_WEIGHTS[k] * 100) / sum); relative += (parts[k] as number) * (RELATIVE_WEIGHTS[k] / sum); }
    const base = baseScoreOf(h);
    const over = overCapShare(price, cap);
    const w: Warning[] = warnings.map((code) => ({ code, severity: 'info' as const, stay_id: ctx.stay.stay_id }));
    if (over > 0) w.push({ code: 'SLIGHTLY_OVER_BUDGET', severity: over > OVER_CAP_STRONG ? 'warn' : 'info', stay_id: ctx.stay.stay_id, params: { over_pct: Math.round(over * 1000) / 10 } });
    return { hotel: h, price_jpy: price, over_cap: over, base: r3(base), relative: r3(relative), total: r3(TOTAL_SPLIT.base * base + TOTAL_SPLIT.relative * relative), parts, weights, warnings: w };
  });
}

/** Deterministic order: under-cap hotels first, then total score, then anime points, then id. */
export function rankScored(list: Scored[]): Scored[] {
  const extra = (s: Scored) => Math.max(0, ...s.hotel.clusters.map((c) => (c.extra_direct ? ANIME_DIRECT : c.extra_points ?? 0)));
  return [...list].sort((a, b) => (a.over_cap > 0 ? 1 : 0) - (b.over_cap > 0 ? 1 : 0) || b.total - a.total || extra(b) - extra(a) || a.hotel.id.localeCompare(b.hotel.id));
}

// ---------------------------------------------------------------- fallback ladder (architecture 3.5)
export type FallbackStep = 'under_cap' | 'over_cap' | 'neighbour_cluster' | 'move_night';
export interface StayRanking {
  step: FallbackStep;
  ranked: Scored[];
  /** clusters the ranked hotels were taken from (the base's own, or the neighbours for step 3) */
  cluster_ids: string[];
  warnings: Warning[];
}

/** Clusters near the base clusters, nearest first, excluding the base's own. */
export function neighbourClusters(clusters: Cluster[], baseIds: string[]): string[] {
  const base = clusters.filter((c) => baseIds.includes(c.id));
  const dist = (c: Cluster) => Math.min(...base.map((b) => haversineKm(b.centre, c.centre)));
  return clusters.filter((c) => !baseIds.includes(c.id) && base.length)
    .map((c) => ({ id: c.id, d: dist(c) })).filter((x) => x.d <= NEIGHBOUR_MAX_KM)
    .sort((a, b) => a.d - b.d || a.id.localeCompare(b.id)).slice(0, NEIGHBOUR_MAX_CLUSTERS).map((x) => x.id);
}

/** cluster id -> anime ids with places in it, from the planner index locations. */
export function clusterAnimeMap(locations: Pick<Place, 'cluster_ids' | 'anime_ids'>[]): Record<string, string[]> {
  const m: Record<string, Set<string>> = {};
  for (const l of locations) for (const c of l.cluster_ids || []) for (const a of l.anime_ids || []) (m[c] ||= new Set()).add(a);
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, [...v].sort()]));
}

/**
 * Rank hotels for one night/stay with the three-step fallback:
 * 1. a hotel within the cap (else up to 25% over, with a warning); 2. a hotel in a neighbouring cluster; 3. suggest moving one night (empty list).
 * A hotel with no live price is never offered. Needs `ctx.live`.
 */
export function rankStay(hotels: ScoredHotel[], ctx: ScoreContext, neighbourIds: string[] = []): StayRanking {
  const own = rankScored(scoreHotels(hotels, ctx));
  if (own.length) {
    const under = own.some((s) => s.over_cap === 0);
    const warnings: Warning[] = under ? [] : [{ code: 'NO_HOTEL_UNDER_CAP', severity: 'warn', stay_id: ctx.stay.stay_id, params: { step: 'over_cap', cap_jpy: ctx.brief.nightly_cap_jpy ?? 0 } }];
    return { step: under ? 'under_cap' : 'over_cap', ranked: own, cluster_ids: ctx.clusterIds, warnings };
  }
  const near = neighbourIds.filter((id) => !ctx.clusterIds.includes(id));
  const nb = near.length ? rankScored(scoreHotels(hotels, ctx, near)) : [];
  if (nb.length) {
    const w: Warning[] = [{ code: 'NO_HOTEL_UNDER_CAP', severity: 'warn', stay_id: ctx.stay.stay_id, params: { step: 'neighbour_cluster', cap_jpy: ctx.brief.nightly_cap_jpy ?? 0 } }, { code: 'NEIGHBOUR_CLUSTER_HOTEL', severity: 'warn', stay_id: ctx.stay.stay_id }];
    return { step: 'neighbour_cluster', ranked: nb, cluster_ids: near, warnings: w };
  }
  return { step: 'move_night', ranked: [], cluster_ids: [], warnings: [{ code: 'NO_HOTEL_UNDER_CAP', severity: 'warn', stay_id: ctx.stay.stay_id, params: { step: 'move_night', cap_jpy: ctx.brief.nightly_cap_jpy ?? 0 } }, { code: 'MOVE_ONE_NIGHT_SUGGESTED', severity: 'warn', stay_id: ctx.stay.stay_id }] };
}
