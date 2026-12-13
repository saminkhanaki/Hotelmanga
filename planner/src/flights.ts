import type { Brief, FlightOffer, FlightRanking, LockedWindow } from '../../packages/contract/src/index.ts';
import { C, addDays, daysBetween, usableTime, toMin } from './time.ts';

export type Region = 'kanto' | 'kansai';
export const AIRPORTS_BY_REGION: Record<Region, string[]> = { kanto: ['HND', 'NRT'], kansai: ['KIX', 'ITM'] };

export interface FlightQuery { out_date: string; ret_date: string; airport: string; shift_days: number }

/** True when the stay may be shorter than the 10-night default: the user stated nights, or fixed both dates. */
export function shortStayAllowed(b: Brief): boolean {
  return b.dates.nights != null || (b.dates.start_date != null && b.dates.end_date != null);
}

export function wantedNights(b: Brief): number {
  if (b.dates.nights != null) return b.dates.nights;
  if (b.dates.start_date && b.dates.end_date) return daysBetween(b.dates.start_date, b.dates.end_date);
  return C.min_nights_default;
}

/**
 * Queries to try, in order: shift 0 first, then 1, 2, 3 days (outbound earlier or later, return keeps the nights),
 * each over the region's airports. Needs start_date; a month-only brief has no queries until a date is picked.
 */
export function searchWindow(b: Brief, region: Region = 'kanto'): FlightQuery[] {
  const start = b.dates.start_date;
  if (!start) return [];
  const nights = wantedNights(b);
  const out: FlightQuery[] = [];
  const fixedBoth = b.dates.start_date != null && b.dates.end_date != null && b.dates.nights == null;
  for (let shift = 0; shift <= C.flight_date_shift_days_max; shift++) {
    for (const sign of shift === 0 ? [0] : [1, -1]) {
      const d = addDays(start, shift * sign);
      // a fixed end date does not move; otherwise the return keeps the night count (never fewer than the minimum)
      const ret = fixedBoth ? b.dates.end_date! : addDays(d, nights);
      if (daysBetween(d, ret) < 1) continue;
      if (!shortStayAllowed(b) && daysBetween(d, ret) < C.min_nights_default) continue;
      for (const airport of AIRPORTS_BY_REGION[region]) out.push({ out_date: d, ret_date: ret, airport, shift_days: shift });
    }
  }
  return out;
}

/** Drop offers that break the night rule. */
export function acceptable(offers: FlightOffer[], b: Brief): FlightOffer[] {
  const min = shortStayAllowed(b) ? 1 : C.min_nights_default;
  return offers.filter((o) => o.nights >= min && o.nights <= C.nights_range[1]);
}

const tm = (o: FlightOffer): number => o.total_minutes ?? Number.MAX_SAFE_INTEGER;

/** Deterministic: ties break by the other criterion, then offer_id. Fills rank_tags (cheapest, fastest, balanced). */
export function rank(offers: FlightOffer[]): Record<FlightRanking, FlightOffer[]> & { tagged: FlightOffer[] } {
  const byPrice = [...offers].sort((a, b) => a.price.amount - b.price.amount || tm(a) - tm(b) || a.offer_id.localeCompare(b.offer_id));
  const byTime = [...offers].sort((a, b) => tm(a) - tm(b) || a.price.amount - b.price.amount || a.offer_id.localeCompare(b.offer_id));
  const pr = new Map(byPrice.map((o, i) => [o.offer_id, i]));
  const tr = new Map(byTime.map((o, i) => [o.offer_id, i]));
  const balanced = [...offers].sort((a, b) =>
    pr.get(a.offer_id)! + tr.get(a.offer_id)! - (pr.get(b.offer_id)! + tr.get(b.offer_id)!) ||
    a.price.amount - b.price.amount || a.offer_id.localeCompare(b.offer_id));
  const tags = new Map<string, FlightRanking[]>();
  const add = (o: FlightOffer | undefined, t: FlightRanking) => { if (o) tags.set(o.offer_id, [...(tags.get(o.offer_id) ?? []), t]); };
  add(byPrice[0], 'cheapest'); add(byTime[0], 'fastest'); add(balanced[0], 'balanced');
  const tagged = offers.map((o) => ({ ...o, rank_tags: tags.get(o.offer_id) ?? [] }));
  const by = new Map(tagged.map((o) => [o.offer_id, o]));
  const map = (l: FlightOffer[]) => l.map((o) => by.get(o.offer_id)!);
  return { cheapest: map(byPrice), fastest: map(byTime), balanced: map(balanced), tagged };
}

/** At most 3 offers shown: one per ranking, without repeats (design: max_flight_offers_shown). */
export function shortlist(offers: FlightOffer[]): FlightOffer[] {
  const r = rank(offers);
  const seen = new Set<string>();
  const out: FlightOffer[] = [];
  for (const k of ['cheapest', 'fastest', 'balanced'] as const) {
    const o = r[k].find((x) => !seen.has(x.offer_id));
    if (o) { seen.add(o.offer_id); out.push(o); }
  }
  return out.slice(0, C.max_flight_offers_shown);
}

export interface TypedWindow { arrive_at: string | null; depart_at: string | null; arrival_airport?: string | null; departure_airport?: string | null }

function withTime(dt: string | null, fallbackDate: string): { at: string; assumed: boolean } {
  if (!dt) return { at: `${fallbackDate}T${C.assumed_flight_time}`, assumed: true };
  if (dt.length === 10) return { at: `${dt}T${C.assumed_flight_time}`, assumed: true };
  return { at: dt.slice(0, 16), assumed: false };
}

/** Lock the trip from a chosen offer or from typed dates (own tickets / one way / in Japan). */
export function lockTrip(src: FlightOffer | TypedWindow): LockedWindow {
  const isOffer = 'outbound' in src;
  const arriveRaw = isOffer ? src.outbound.arrive_local : src.arrive_at;
  const departRaw = isOffer ? src.inbound.depart_local : src.depart_at;
  const assumedFromOffer = isOffer && (src.outbound.assumed_time || src.inbound.assumed_time);
  const a = withTime(arriveRaw, (arriveRaw ?? departRaw ?? '').slice(0, 10));
  const d = withTime(departRaw, (departRaw ?? arriveRaw ?? '').slice(0, 10));
  const nights = daysBetween(a.at.slice(0, 10), d.at.slice(0, 10));
  const w: LockedWindow = {
    arrive_at: a.at, depart_at: d.at,
    arrival_airport: isOffer ? src.outbound.to : (src.arrival_airport ?? 'HND'),
    departure_airport: isOffer ? src.inbound.from : (src.departure_airport ?? src.arrival_airport ?? 'HND'),
    nights, day1_mode: 'normal', last_day_mode: 'normal',
    assumed_time: a.assumed || d.assumed || assumedFromOffer, short_stay: nights < C.min_nights_default,
  };
  const first = usableTime(w, 1);
  w.day1_mode = first.from >= toMin('17:00') ? 'evening_only' : first.from > toMin(C.usable_day.from) ? 'late_start' : 'normal';
  const last = usableTime(w, nights + 1);
  w.last_day_mode = last.minutes < 120 ? 'transfer_morning' : last.until < toMin(C.usable_day.until) ? 'early_end' : 'normal';
  return w;
}

export interface FlightState { ranking: FlightRanking; rejected_offer_ids: string[]; shift_days_tried: number; airports_tried: string[] }
export type Next =
  | { kind: 'offer'; offer: FlightOffer }
  | { kind: 'widen'; shift_days: number; airport: string | null }
  | { kind: 'exhausted' };

/** After a rejection: next unrejected offer in the user's ranking; else widen dates 1, 2, 3 days, then airports; else exhausted. */
export function proposeNext(state: FlightState, offers: FlightOffer[], region: Region = 'kanto'): Next {
  const left = offers.filter((o) => !state.rejected_offer_ids.includes(o.offer_id));
  if (left.length) return { kind: 'offer', offer: rank(left)[state.ranking][0] };
  if (state.shift_days_tried < C.flight_date_shift_days_max) return { kind: 'widen', shift_days: state.shift_days_tried + 1, airport: null };
  const untried = AIRPORTS_BY_REGION[region].find((a) => !state.airports_tried.includes(a));
  if (untried) return { kind: 'widen', shift_days: state.shift_days_tried, airport: untried };
  return { kind: 'exhausted' };
}
