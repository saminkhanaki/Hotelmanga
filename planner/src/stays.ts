import type { Base, Brief, BookRef, HotelChoice, Money, Stay, StayPlan, StayStyle, Warning, BudgetFit } from '../../packages/contract/src/index.ts';
import { C } from './time.ts';
import { nightlyCap } from './budget.ts';
import { scoreHotels, rankScored, rankStay } from './hotel-scoring.ts';
import type { LivePrices, ScoredHotel, StayRanking, FallbackStep } from './hotel-scoring.ts';

/** Quality and facilities, not price. Optional on every hotel: missing or empty means not audited yet. */
export type QualityClass = 'budget' | 'mid' | 'prime' | 'luxury';
export const QUALITY_CLASSES: readonly QualityClass[] = ['budget', 'mid', 'prime', 'luxury'];
/** Safe reader: anything that is not one of the four classes (missing, null, empty, unknown text) is null. */
export function qualityClassOf(h: Pick<StayHotel, 'quality_class'>): QualityClass | null {
  const q = typeof h.quality_class === 'string' ? h.quality_class.trim().toLowerCase() : '';
  return (QUALITY_CLASSES as readonly string[]).includes(q) ? (q as QualityClass) : null;
}

/** Fields of an index hotel record the stay logic reads. Bank fields are optional: empty means unknown, never guessed. */
export interface StayHotel {
  id: string; categories: string[]; quality_class?: QualityClass | null; base_score?: Record<string, number> | null;
  clusters: { cluster_id: string; role: string; distance_km: number; mood_user?: number | null; mood_claude?: number | null; extra_points?: number; extra_direct?: boolean }[];
  closed?: boolean; is_capsule?: boolean | null; allows_children?: boolean | null; pet_friendly?: boolean | null;
  gender_policy?: 'mixed' | 'women-only' | 'men-only' | null; nightly_usd_min?: number; nightly_usd_max?: number;
}

export const USD_JPY = 150; // rough conversion, prices are always shown as approximate
const NO_CHILDREN_CATEGORIES = new Set(['capsule-cyberpunk', 'manga-kissa']);

// ------------------------------------------------------------ 1. allocate nights to categories and bases
/**
 * Nights per category are split evenly in the order given; hints ("last 2 nights a regular hotel") take their nights
 * from the end of the trip. A new stay starts when the base or the category changes.
 */
export function allocateStays(bases: Base[], categories: StayStyle[], hints: { category: StayStyle; nights: number }[] = []): StayPlan {
  const cats = categories.slice(0, C.max_stay_styles);
  const total = bases.reduce((s, b) => s + b.nights, 0);
  const perNight: StayStyle[] = [];
  const hintNights = hints.reduce((s, h) => s + h.nights, 0);
  const main = Math.max(0, total - hintNights);
  const list = cats.length ? cats : (['general'] as StayStyle[]);
  for (let i = 0; i < main; i++) perNight.push(list[Math.min(list.length - 1, Math.floor((i * list.length) / Math.max(1, main)))]);
  for (const h of hints) for (let i = 0; i < h.nights; i++) perNight.push(h.category);
  perNight.length = total;

  const stays: Stay[] = [];
  let n = 0;
  for (const b of bases) {
    let start = n;
    for (let i = 0; i < b.nights; i++) {
      const last = i === b.nights - 1;
      const cat = perNight[n + i];
      const next = last ? null : perNight[n + i + 1];
      if (last || next !== cat) {
        const nights = n + i + 1 - start;
        const offset = start - n;
        stays.push({
          stay_id: `s${stays.length + 1}`, base_id: b.base_id, category: cat, nights,
          check_in: addDaysLocal(b.check_in, offset), check_out: addDaysLocal(b.check_in, offset + nights), status: 'planned', hotel_id: null,
        });
        start = n + i + 1;
      }
    }
    n += b.nights;
  }
  const changes = Math.max(0, stays.length - 1);
  const warnings: Warning[] = [];
  if (changes > Math.floor(total / C.hotel_change_warning.per_nights) * C.hotel_change_warning.more_than_changes) {
    warnings.push({ code: 'MANY_HOTEL_CHANGES', severity: 'warn', params: { changes, nights: total } });
  }
  return { stays, hotel_changes: changes, warnings };
}
function addDaysLocal(d: string, n: number): string {
  const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10);
}

// ------------------------------------------------------------ 2. traveller rules (hard filters, before scoring)
export function passesTravellerRules(h: StayHotel, b: Brief): { ok: boolean; warnings: Warning['code'][] } {
  const w: Warning['code'][] = [];
  if (h.closed) return { ok: false, warnings: w };
  const t = b.travellers;
  const kids = t.child_ages.length > 0;
  const capsule = h.is_capsule === true || h.categories.some((c) => NO_CHILDREN_CATEGORIES.has(c));
  if (kids && (capsule || h.allows_children === false)) return { ok: false, warnings: ['CAPSULE_WITH_CHILDREN_BLOCKED'] };
  if (kids && h.allows_children == null) w.push('CAPSULE_CHILDREN_UNKNOWN');
  if (t.pet && h.pet_friendly !== true) return { ok: false, warnings: ['PET_POLICY_UNKNOWN'] };
  const onlyWomen = t.women > 0 && t.men === 0 && !kids;
  const onlyMen = t.men > 0 && t.women === 0 && !kids;
  if (h.gender_policy === 'women-only' && !onlyWomen) return { ok: false, warnings: w };
  if (h.gender_policy === 'men-only' && !onlyMen) return { ok: false, warnings: w };
  return { ok: true, warnings: w };
}

// ------------------------------------------------------------ 3. price and budget
export function nightlyJpy(h: StayHotel): { jpy: number | null; kind: HotelChoice['price_kind'] } {
  if (h.nightly_usd_min != null) {
    const mid = h.nightly_usd_max != null ? (h.nightly_usd_min + h.nightly_usd_max) / 2 : h.nightly_usd_min;
    return { jpy: Math.round(mid * USD_JPY), kind: 'estimate' };
  }
  return { jpy: null, kind: 'unknown' }; // no stored price band any more: the live API price is the only price
}

/** Hidden hotels are dropped; slightly_over ones stay and carry the flag. */
export function filterByBudget<T extends StayHotel>(hotels: T[], capJpy: number | null): { hotel: T; fit: BudgetFit }[] {
  return hotels.map((hotel) => ({ hotel, fit: nightlyCap(nightlyJpy(hotel).jpy, capJpy) })).filter((x) => x.fit !== 'hidden');
}

// ------------------------------------------------------------ 4. ranking (scoring itself lives in hotel-scoring.ts, weights in hotel-weights.ts)
export interface Candidate { hotel: StayHotel; fit: BudgetFit; score: number; warnings: Warning['code'][]; price_jpy?: number | null; extra_warnings?: Warning[] }

/** What the scorer needs besides the hotels. All optional so older callers keep working. */
export interface CandidateOpts {
  /** live price per night (JPY) per hotel id. With it a hotel with no price is never offered (strict mode). */
  live?: LivePrices | null;
  /** days per chosen anime in the plan; default: one day for each anime in the brief */
  animeDays?: Record<string, number>;
  clusterAnime?: Record<string, string[]>;
  /** neighbouring clusters for fallback step 2 (see neighbourClusters) */
  neighbourIds?: string[];
}
export interface StayCandidates { step: FallbackStep; candidates: Candidate[]; warnings: Warning[] }

/** Valid hotels for one stay, best first, plus the fallback step used and its warnings. Deterministic. */
export function candidatesForStay(stay: Stay, baseClusterIds: string[], hotels: StayHotel[], brief: Brief, opts: CandidateOpts = {}): StayCandidates {
  const animeDays = opts.animeDays ?? Object.fromEntries(brief.anime_ids.map((a) => [a, 1]));
  const ctx = { brief, stay, clusterIds: baseClusterIds, live: opts.live ?? null, animeDays, clusterAnime: opts.clusterAnime ?? {} };
  const all = hotels as ScoredHotel[];
  const warnCodes = (h: StayHotel) => passesTravellerRules(h, brief).warnings;
  if (ctx.live) {
    const r: StayRanking = rankStay(all, ctx, opts.neighbourIds ?? []);
    const candidates = r.ranked.map((x) => ({ hotel: x.hotel, fit: (x.over_cap > 0 ? 'slightly_over' : 'ok') as BudgetFit, score: x.total, warnings: warnCodes(x.hotel), price_jpy: x.price_jpy, extra_warnings: x.warnings.filter((w) => w.code === 'SLIGHTLY_OVER_BUDGET') }));
    return { step: r.step, candidates, warnings: r.warnings };
  }
  // transitional: no live prices wired in yet. Ranks without the price part; the stored USD range, when a hotel has one, still filters by the cap.
  const scored = rankScored(scoreHotels(all, ctx));
  const byId = new Map(scored.map((x) => [x.hotel.id, x]));
  const budgeted = filterByBudget(scored.map((x) => x.hotel), brief.nightly_cap_jpy);
  const candidates = budgeted.map((x) => ({ hotel: x.hotel, fit: x.fit, score: byId.get(x.hotel.id)!.total, warnings: warnCodes(x.hotel) }))
    .sort((a, b) => b.score - a.score || (a.fit === b.fit ? 0 : a.fit === 'ok' ? -1 : 1) || a.hotel.id.localeCompare(b.hotel.id));
  return { step: 'under_cap', candidates, warnings: [] };
}

/** Same as candidatesForStay, list only (the signature the planner flow already uses). */
export function candidatesFor(stay: Stay, baseClusterIds: string[], hotels: StayHotel[], brief: Brief, opts: CandidateOpts = {}): Candidate[] {
  return candidatesForStay(stay, baseClusterIds, hotels, brief, opts).candidates;
}

// ------------------------------------------------------------ 5. choices
function choiceFrom(stay: Stay, c: Candidate, mode: 'planner' | 'manual', seen: string[], exhausted: boolean): HotelChoice {
  const live = typeof c.price_jpy === 'number';
  const p = live ? { jpy: c.price_jpy as number, kind: 'live' as const } : nightlyJpy(c.hotel);
  const nightly: Money | null = p.jpy == null ? null : { amount: p.jpy, currency: 'JPY', approx: !live };
  const warnings: Warning[] = c.warnings.map((code) => ({ code, severity: 'info' as const, stay_id: stay.stay_id }));
  if (c.fit === 'slightly_over') warnings.push(...(c.extra_warnings?.length ? c.extra_warnings : [{ code: 'SLIGHTLY_OVER_BUDGET' as const, severity: 'info' as const, stay_id: stay.stay_id }]));
  return {
    stay_id: stay.stay_id, hotel_id: c.hotel.id, mode,
    total_price: nightly ? { ...nightly, amount: nightly.amount * stay.nights } : null, nightly_price: nightly,
    price_kind: p.kind, fit: c.fit,
    reason: '', // filled by the Haiku step with hotel facts only (4-m12); never mentions how many alternatives exist
    book_ref: { ref_id: `hotel-${stay.stay_id}`, kind: 'hotel', target_id: c.hotel.id, params: { check_in: stay.check_in, check_out: stay.check_out } },
    seen_hotel_ids: seen, exhausted, warnings,
  };
}

/** No hotel in the bank for this base: an Agoda area search stands in (the server builds the link). */
export function areaSearchChoice(stay: Stay, mode: 'planner' | 'manual', cityKey: string, extra: Warning[] = []): HotelChoice {
  const book_ref: BookRef = { ref_id: `area-${stay.stay_id}`, kind: 'area_search', target_id: null, params: { area: cityKey, check_in: stay.check_in, check_out: stay.check_out } };
  return {
    stay_id: stay.stay_id, hotel_id: null, mode, total_price: null, nightly_price: null, price_kind: 'unknown', fit: 'ok', reason: '',
    book_ref, seen_hotel_ids: [], exhausted: false, warnings: [{ code: 'NO_HOME_HOTEL', severity: 'info', stay_id: stay.stay_id }, ...extra],
  };
}

/** Planner mode: one best hotel, nothing else exposed (no list, no count). */
export function proposeHotel(stay: Stay, cands: Candidate[], cityKey: string, extra: Warning[] = []): HotelChoice {
  if (!cands.length) return areaSearchChoice(stay, 'planner', cityKey, extra);
  const choice = choiceFrom(stay, cands[0], 'planner', [cands[0].hotel.id], false);
  return extra.length ? { ...choice, warnings: [...choice.warnings, ...extra.filter((w) => !choice.warnings.some((x) => x.code === w.code))] } : choice;
}

/** After a rejection in planner mode: every other valid hotel, best first. The caller shows them all and never a count. */
export function alternatives(stay: Stay, cands: Candidate[], seen: string[]): HotelChoice[] {
  return cands.filter((c) => !seen.includes(c.hotel.id)).map((c) => choiceFrom(stay, c, 'planner', [...seen, c.hotel.id], false));
}

/** Manual mode: next unseen hotel; after the last one the first is shown again with exhausted = true. */
export function nextAlternative(stay: Stay, cands: Candidate[], seen: string[], cityKey: string): HotelChoice {
  if (!cands.length) return areaSearchChoice(stay, 'manual', cityKey);
  const next = cands.find((c) => !seen.includes(c.hotel.id));
  if (next) return choiceFrom(stay, next, 'manual', [...seen, next.hotel.id], false);
  return choiceFrom(stay, cands[0], 'manual', [cands[0].hotel.id], true);
}

// ------------------------------------------------------------ 6. confirmation
export function confirmStay(plan: StayPlan, stayId: string, hotelId: string | null): StayPlan {
  const stays = plan.stays.map((s) => (s.stay_id === stayId ? { ...s, status: 'confirmed' as const, hotel_id: hotelId } : s));
  return { ...plan, stays };
}
/** The itinerary is written only when every stay is confirmed. */
export function allConfirmed(plan: StayPlan): boolean {
  return plan.stays.length > 0 && plan.stays.every((s) => s.status === 'confirmed');
}
