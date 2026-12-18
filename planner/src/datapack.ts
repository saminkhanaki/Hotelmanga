// Data pack builder (Part 4-m16). The code gathers every fact the plan writer may use; the writer gets nothing else.
// Lists are shortlists to keep tokens low. No URLs go in: the server builds links from the slot ids (4-m19).
import type { DataPack, PackEvent, PackHotel, PackLeg, PackPlace, PackRegion, PackVenue, PackLinkSlot, PackMissing } from '../../packages/contract/src/index.ts';
import type { Brief, LockedWindow, PlannerIndex, TravelMatrix, Place } from './types.ts';
import { C, addDays, usableTime, dateOf } from './time.ts';
import { haversineKm } from './geo.ts';
import { placeScore, matchEvents } from './scoring.ts';
import { regionsFor, legBetween, AIRPORTS, maxBases, MIN_BASE_NIGHTS, MAX_LEG_MIN } from './bases.ts';
import { rankStay, clusterAnimeMap } from './hotel-scoring.ts';
import type { LivePrices, ScoredHotel } from './hotel-scoring.ts';
import { calendarFlags } from './calendar.ts';

/** Shortlist sizes. Measured token sizes for them are in docs/datapack-token-report.md. */
export const PACK_LIMITS = { regions: 5, places_per_region: 12, hotels_per_style: 4, venues_per_region: 6, events: 8 } as const;

/** The planner index with the bank tables the pack reads. Venue, ticket and transport rows are empty today (4-m21). */
export interface PackIndex extends Omit<PlannerIndex, 'hotels'> {
  hotels: ScoredHotel[];
  venues?: BankRow[]; tickets?: BankRow[]; transport_routes?: BankRow[];
}
type BankRow = Record<string, any>;

export interface PackInput { idx: PackIndex; matrix: TravelMatrix; brief: Brief; window: LockedWindow; live: LivePrices | null }

const cut = (s: unknown, n: number): string | null => (typeof s === 'string' && s.trim() ? s.trim().slice(0, n) : null);
const unverified = (row: BankRow) => typeof row.status === 'string' && row.status !== 'verified';
const BUS_FERRY = /\b(bus|ferry|boat|taxi|cable car|ropeway|car)\b/i;

function airportMinutes(airport: string, anchor: { lat: number; lng: number }): number {
  const a = AIRPORTS[airport] ?? AIRPORTS.HND;
  return Math.round(30 + ((haversineKm(a, anchor) * 1.4) / 80) * 60); // same rule as the matrix estimate: 30 min + 80 km/h on 1.4x distance
}

/** The regions the pack covers: best scores first, plus every region with an event in the trip. */
function chooseRegions(idx: PackIndex, matrix: TravelMatrix, brief: Brief, w: LockedWindow) {
  const { regions: rs, eventRegions } = regionsFor(idx, matrix, brief, w);
  const chosen = [...rs.filter((r) => r.score > 1 || eventRegions.includes(r)).slice(0, PACK_LIMITS.regions)];
  for (const er of eventRegions) if (!chosen.includes(er)) chosen.push(er);
  return chosen;
}

/**
 * Hotels worth asking the live price API about: for each region and chosen style, the best `perStyle` hotels that pass the hard
 * filters, ranked as if every hotel had a price at the cap. Keeps the live calls small (the pack only keeps the best few anyway).
 */
export function candidateHotelIds(idx: PackIndex, matrix: TravelMatrix, brief: Brief, w: LockedWindow, perStyle = 6): string[] {
  const chosen = chooseRegions(idx, matrix, brief, w);
  const styles = brief.stay_styles.length ? brief.stay_styles : (['general'] as const);
  const animeDays = Object.fromEntries(brief.anime_ids.map((a) => [a, 1]));
  const clusterAnime = clusterAnimeMap(idx.locations);
  const flat: LivePrices = Object.fromEntries(idx.hotels.map((h) => [h.id, brief.nightly_cap_jpy ?? 15000]));
  const out = new Set<string>();
  for (const r of chosen) for (const style of styles) {
    const stay = { stay_id: `cand-${r.key}-${style}`, base_id: r.key, category: style, nights: 3, check_in: dateOf(w.arrive_at), check_out: addDays(dateOf(w.arrive_at), 3), status: 'planned' as const, hotel_id: null };
    const rk = rankStay(idx.hotels, { brief, stay, clusterIds: r.clusterIds, live: flat, animeDays, clusterAnime }, []);
    for (const s of rk.ranked.slice(0, perStyle)) out.add(s.hotel.id);
  }
  return [...out];
}

export function buildDataPack(inp: PackInput): DataPack {
  const { idx, matrix, brief, window: w, live } = inp;
  const L = PACK_LIMITS;
  const missing: PackMissing[] = [];
  const notPeerReviewed = new Set<string>();
  const slots: PackLinkSlot[] = [];

  const placeById = new Map(idx.locations.map((p) => [p.id, p]));
  const clusterAnime = clusterAnimeMap(idx.locations);
  const chosen = chooseRegions(idx, matrix, brief, w);
  const styles = brief.stay_styles.length ? brief.stay_styles : (['general'] as const);
  const animeDays = Object.fromEntries(brief.anime_ids.map((a) => [a, 1]));
  const hubName = new Map(matrix.hubs.map((h) => [h.id, h.name_en]));
  const tickets = idx.tickets ?? [];
  const ticketFor = new Map(tickets.map((t) => [String(t.target_id ?? ''), t]));
  if (!live) missing.push('live_hotel_prices');
  if (!(idx.venues ?? []).length) missing.push('venues');
  if (!tickets.length) missing.push('tickets');
  if (!(idx.transport_routes ?? []).length) missing.push('airport_transfers');

  const regions: PackRegion[] = chosen.map((r) => {
    const cset = new Set(r.clusterIds);
    // places: best by score, unique
    const seen = new Set<string>();
    const places: PackPlace[] = [];
    const cand: { p: Place; cluster: string; s: number }[] = [];
    for (const cid of r.clusterIds) {
      const cl = idx.clusters.find((c) => c.id === cid);
      if (!cl) continue;
      for (const pid of cl.place_ids) { const p = placeById.get(pid); if (p && !seen.has(pid)) { seen.add(pid); cand.push({ p, cluster: cid, s: placeScore(p, brief) }); } }
    }
    cand.sort((a, b) => b.s - a.s || a.p.id.localeCompare(b.p.id));
    for (const { p, cluster } of cand.filter((x) => x.s > 0).slice(0, L.places_per_region)) {
      const how = cut((p as any).how_to_get_there, 160);
      const cl = idx.clusters.find((c) => c.id === cluster)!;
      places.push({
        id: p.id, name: p.name_en, cluster_id: cluster, place_type: p.place_type, visit_minutes: p.visit_minutes, anime_ids: p.anime_ids,
        confidence: p.match_confidence, how_to_get_there: how, needs_bus_ferry_or_car: cl.mode === 'car_taxi' || (!!how && BUS_FERRY.test(how)),
      });
    }
    // hotels: scored with live prices per chosen style; none without live prices
    const hotels: Record<string, PackHotel[]> = {};
    for (const style of styles) {
      hotels[style] = [];
      if (!live) continue;
      const stay = { stay_id: `pack-${r.key}-${style}`, base_id: r.key, category: style, nights: 3, check_in: dateOf(w.arrive_at), check_out: addDays(dateOf(w.arrive_at), 3), status: 'planned' as const, hotel_id: null };
      const rk = rankStay(idx.hotels, { brief, stay, clusterIds: r.clusterIds, live, animeDays, clusterAnime }, []);
      for (const s of rk.ranked.slice(0, L.hotels_per_style)) {
        const h = s.hotel;
        const home = h.clusters.find((c) => cset.has(c.cluster_id));
        hotels[style].push({
          id: h.id, name: (h as any).name_en ?? h.id, style, cluster_id: home?.cluster_id ?? null, nightly_jpy: s.price_jpy!, over_cap_pct: Math.round(s.over_cap * 1000) / 10,
          score: Math.round(s.total * 10) / 10, guest_score: h.guest_rating?.score ?? null, quality_class: (h.quality_class as string) || null, slot: `hotel:${h.id}`,
        });
        slots.push({ slot: `hotel:${h.id}`, for_id: h.id, kind: 'hotel', label: (h as any).name_en ?? h.id });
      }
    }
    // venues
    const venues: PackVenue[] = (idx.venues ?? []).filter((v) => cset.has(v.cluster_id) || (v.also_cluster_ids || []).some((c: string) => cset.has(c)))
      .sort((a, b) => Number(!!b.anime_ids?.some((x: string) => brief.anime_ids.includes(x))) - Number(!!a.anime_ids?.some((x: string) => brief.anime_ids.includes(x))) || String(a.id).localeCompare(String(b.id)))
      .slice(0, L.venues_per_region).map((v) => {
        if (unverified(v)) notPeerReviewed.add(v.id);
        return { id: v.id, name: v.name_en, kind: v.kind, cluster_id: v.cluster_id, hours_note: cut(v.hours_note, 120), closed_days: v.closed_days ?? [], reservation_needed: v.reservation_needed ?? null, price_band: v.price_band ?? null, why_pick: cut(v.why_pick, 140), ...(unverified(v) ? { not_peer_reviewed: true } : {}) };
      });
    return {
      id: r.key, hub: r.hub, hub_name: hubName.get(r.hub) ?? r.hub, cluster_ids: r.clusterIds, score: r.score,
      from_arrival_airport: { approx_minutes: airportMinutes(w.arrival_airport, r.anchor), source: 'estimate' as const },
      places, hotels, venues,
    };
  });

  // legs between every pair of regions (rail, from the matrix)
  const legs: PackLeg[] = [];
  for (let i = 0; i < regions.length; i++) for (let j = i + 1; j < regions.length; j++) {
    if (regions[i].hub === regions[j].hub) { legs.push({ from_region: regions[i].id, to_region: regions[j].id, mode: 'rail', approx_minutes: 20, source: 'estimate' }); continue; }
    const l = legBetween(regions[i].hub, regions[j].hub, matrix);
    legs.push({ from_region: regions[i].id, to_region: regions[j].id, mode: 'rail', approx_minutes: l.minutes, source: l.source === 'travel-matrix' ? 'travel-matrix' : 'estimate' });
  }

  // events that overlap the trip
  const events: PackEvent[] = matchEvents(idx as unknown as PlannerIndex, brief, w).slice(0, L.events).map(({ event: e, first, last }) => {
    const t = ticketFor.get(e.id);
    const ev = e as any;
    if (unverified(ev)) notPeerReviewed.add(e.id);
    if (t) slots.push({ slot: `ticket:${e.id}`, for_id: e.id, kind: 'ticket', label: e.name });
    return { id: e.id, name: e.name, kind: ev.kind ?? 'event', anime_ids: e.anime_ids, city: e.city, prefecture: e.prefecture, venue: cut(ev.venue, 80), start: e.start!, end: e.end!, first_day_in_trip: first, last_day_in_trip: last, ticket_slot: t ? `ticket:${e.id}` : null, ...(unverified(ev) ? { not_peer_reviewed: true } : {}) };
  });
  if (brief.anime_ids.length && !events.length) missing.push('events');

  for (const t of idx.transport_routes ?? []) if (String(t.from_airport) === w.arrival_airport) slots.push({ slot: `transfer:${t.id}`, for_id: t.id, kind: 'transfer', label: `${t.from_airport} to ${t.to_area}` });
  const kids = brief.travellers.child_ages.length;
  const u1 = usableTime(w, 1).minutes;
  const uN = usableTime(w, w.nights + 1).minutes;
  const seenSlot = new Set<string>();
  return {
    schema: 'datapack/1',
    trip: { arrive_at: w.arrive_at, depart_at: w.depart_at, arrival_airport: w.arrival_airport, departure_airport: w.departure_airport, nights: w.nights, day1_usable_minutes: u1, last_day_usable_minutes: uN, day1_mode: w.day1_mode, last_day_mode: w.last_day_mode },
    preferences: {
      anime_ids: brief.anime_ids, culture_mix: brief.culture_mix, pace: brief.pace, transport: brief.transport, nightly_cap_jpy: brief.nightly_cap_jpy, stay_styles: [...styles],
      travellers: { adults: brief.travellers.men + brief.travellers.women, children: kids, pet: brief.travellers.pet }, side_interests: brief.side_interests, first_trip: brief.first_trip,
    },
    rules: {
      max_fill_ratio: C.max_fill_ratio, max_bases: maxBases(w.nights), min_nights_per_base: MIN_BASE_NIGHTS, max_rail_leg_minutes: MAX_LEG_MIN,
      max_rides_standard_day: C.max_rides_standard_day, max_transit_minutes_standard_day: C.max_transit_minutes_standard_day,
      hotel_change_warning: `more than ${C.hotel_change_warning.more_than_changes} hotel change per ${C.hotel_change_warning.per_nights} nights warns; styles the user asked for do not count`,
    },
    regions, legs, events,
    calendar: calendarFlags(dateOf(w.arrive_at), dateOf(w.depart_at)),
    link_slots: slots.filter((s) => (seenSlot.has(s.slot) ? false : (seenSlot.add(s.slot), true))),
    missing, not_peer_reviewed: [...notPeerReviewed].sort(),
  };
}

/** Every item the writer may refer to by id, with its kind. The inspector (4-m18) uses this as its allow-list. */
export function packIds(pack: DataPack): Map<string, 'region' | 'place' | 'hotel' | 'event' | 'venue'> {
  const m = new Map<string, 'region' | 'place' | 'hotel' | 'event' | 'venue'>();
  for (const r of pack.regions) {
    m.set(r.id, 'region');
    for (const p of r.places) m.set(p.id, 'place');
    for (const hs of Object.values(r.hotels)) for (const h of hs) m.set(h.id, 'hotel');
    for (const v of r.venues) m.set(v.id, 'venue');
  }
  for (const e of pack.events) m.set(e.id, 'event');
  return m;
}

/** Problems that make a pack unusable: an item without an id, a URL, a duplicate id inside one list. Empty = fine. */
export function checkDataPack(pack: DataPack): string[] {
  const out: string[] = [];
  const text = JSON.stringify(pack);
  if (/https?:\/\//i.test(text) || /www\./i.test(text)) out.push('pack contains a URL');
  const need = (o: { id?: unknown }, where: string) => { if (typeof o.id !== 'string' || !o.id) out.push(`item without id in ${where}`); };
  for (const r of pack.regions) {
    need(r, 'regions');
    for (const p of r.places) need(p, `places of ${r.id}`);
    for (const [s, hs] of Object.entries(r.hotels)) for (const h of hs) need(h, `hotels ${s} of ${r.id}`);
    for (const v of r.venues) need(v, `venues of ${r.id}`);
    const ids = r.places.map((p) => p.id);
    if (new Set(ids).size !== ids.length) out.push(`duplicate place ids in ${r.id}`);
  }
  for (const e of pack.events) need(e, 'events');
  for (const s of pack.link_slots) if (!s.slot || !s.for_id) out.push('link slot without id');
  return out;
}

/** Rough token count of the pack as JSON (about 4 characters per token for English and ids). */
export function packTokens(pack: DataPack): number {
  return Math.ceil(JSON.stringify(pack).length / 4);
}
