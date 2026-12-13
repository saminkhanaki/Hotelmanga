import type { Base, Brief, Cluster, LockedWindow, Place, PlannerIndex, Skeleton, SkeletonDay, Sketch, TravelMatrix, Warning, Leg } from './types.ts';
import type { DayKind } from '../../packages/contract/src/index.ts';
import { C, addDays, fromMin, usableTime } from './time.ts';
import { haversineKm, localMinutes, roadKm } from './geo.ts';
import type { LL } from './geo.ts';
import { placeScore, matchEvents } from './scoring.ts';
import { buildSketches, legBetween, regionsFor } from './bases.ts';
import { scoreClusters } from './scoring.ts';
import { hashSeed } from './rng.ts';

export { buildSketches };
export interface Edits { remove_place_ids?: string[] }
export interface BuildOpts { created?: string; seed?: string; edits?: Edits }

const WALK_KM = 2.5;
const BETWEEN_PLACES_MIN = 10;
const EVENT_MINUTES = 180;
const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** What one outing costs: rides and minutes in transit from the hotel to a cluster and back (design 3.10). */
export function dayCost(anchor: LL, c: Cluster): { rides: number; transit: number; mode: 'walk_transit' | 'car_taxi'; km: number } {
  const urban = c.area === 'urban';
  const km = roadKm(anchor, c.centre, urban);
  if (urban && km <= WALK_KM) return { rides: 0, transit: 0, mode: 'walk_transit', km: Math.round(km * 10) / 10 };
  return { rides: 2, transit: 2 * localMinutes(km, urban), mode: c.mode, km: Math.round(km * 10) / 10 };
}

/** Pick the transport mode for an hop by distance (not rail, that is a leg). */
export function transportFor(km: number, c: Cluster): 'walk_transit' | 'car_taxi' {
  return c.area === 'urban' ? 'walk_transit' : km > 0 ? 'car_taxi' : c.mode;
}

interface BaseState { base: Base; hub: string; anchor: LL; queue: { cluster: Cluster; places: Place[] }[]; left: string[] }

export function buildSkeleton(idx: PlannerIndex, m: TravelMatrix, brief: Brief, window: LockedWindow, sketch: Sketch, opts: BuildOpts = {}): Skeleton {
  const warnings: Warning[] = [];
  const clusters = new Map(idx.clusters.map((c) => [c.id, c]));
  const locs = new Map(idx.locations.map((p) => [p.id, p]));
  const removed = new Set(opts.edits?.remove_place_ids ?? []);
  const scores = scoreClusters(idx, brief);
  const regions = new Map(regionsFor(idx, m, brief, window).regions.map((r) => [r.key, r]));
  const startDate = window.arrive_at.slice(0, 10);
  const used = new Set<string>(); // a place appears once in the whole trip

  // ---- bases
  let night = 0;
  const states: BaseState[] = sketch.bases.map((sb, i) => {
    const region = regions.get(sb.region)!;
    const cs = sb.cluster_ids.map((id) => clusters.get(id)!).filter(Boolean);
    const anchor = region.anchor;
    const hotelsNear = idx.hotels.filter((h) => h.lat != null && h.lng != null).map((h) => ({ h, d: haversineKm(anchor, { lat: h.lat!, lng: h.lng! }) })).sort((a, b) => a.d - b.d || a.h.id.localeCompare(b.h.id))[0];
    const cityKey = hotelsNear && hotelsNear.d < 30 ? `${hotelsNear.h.prefecture}/${hotelsNear.h.city}` : sb.region;
    const base: Base = {
      base_id: `b${i + 1}`, city_key: cityKey, nights: sb.nights,
      check_in: addDays(startDate, night), check_out: addDays(startDate, night + sb.nights),
      cluster_ids: [],
    };
    night += sb.nights;
    const queue = cs.map((c) => ({
      cluster: c,
      places: c.place_ids.map((id) => locs.get(id)).filter((p): p is Place => !!p && !removed.has(p.id))
        .sort((a, b) => placeScore(b, brief) - placeScore(a, brief) || a.id.localeCompare(b.id)),
    })).filter((q) => q.places.length)
      .sort((a, b) => (scores.get(b.cluster.id) ?? 0) - (scores.get(a.cluster.id) ?? 0) || a.cluster.id.localeCompare(b.cluster.id));
    return { base, hub: region.hub, anchor, queue, left: [] };
  });

  // ---- legs
  const legs: Leg[] = [];
  const legMin: number[] = [];
  for (let i = 1; i < states.length; i++) {
    const l = legBetween(states[i - 1].hub, states[i].hub, m);
    legs.push({ from_base: states[i - 1].base.base_id, to_base: states[i].base.base_id, mode: l.mode, approx_hours: l.approx_hours, source: l.source });
    legMin[i] = l.minutes;
  }

  // ---- calendar
  const total = window.nights + 1;
  const dayBase = (d: number): number => {
    const date = addDays(startDate, d - 1);
    let bi = 0;
    states.forEach((s, i) => { if (date >= s.base.check_in) bi = i; });
    return bi;
  };

  // ---- events reserve a day each
  const reserved = new Map<number, { event: ReturnType<typeof matchEvents>[number]['event'] }>();
  for (const me of matchEvents(idx, brief, window)) {
    const evPt = { lat: me.event.lat!, lng: me.event.lng! };
    const cand: number[] = [];
    for (let d = 2; d < total; d++) {
      const date = addDays(startDate, d - 1);
      if (date < me.first || date > me.last || reserved.has(d)) continue;
      const bi = dayBase(d);
      if (states[bi].base.check_in === date && bi > 0) continue; // not on a relocation day
      if (roadKm(states[bi].anchor, evPt, true) <= 24) cand.push(d);
    }
    if (cand.length) reserved.set(cand[0], { event: me.event });
  }

  // ---- days
  const days: SkeletonDay[] = [];
  for (let d = 1; d <= total; d++) {
    const date = addDays(startDate, d - 1);
    const bi = dayBase(d);
    const st = states[bi];
    const u = usableTime(window, d);
    const cap = Math.floor(u.minutes * C.max_fill_ratio);
    const relocation = bi > 0 && date === st.base.check_in && d !== 1;
    const kind: DayKind = d === 1 ? 'arrival' : d === total ? 'departure' : relocation ? 'relocation' : 'standard';
    const items: SkeletonDay['items'] = [];
    let fill = 0, rides = 0, transit = 0;
    let legRides = 0, legTransit = 0; // the rail leg of a relocation day
    const dayClusters: string[] = [];

    if (relocation) {
      const mins = legMin[bi];
      items.push({ kind: 'transfer', mode: 'rail', from: states[bi - 1].base.base_id, to: st.base.base_id, approx_min: mins, distance_km: null });
      fill += mins; rides += 1; transit += mins; legRides = 1; legTransit = mins;
    }
    const ev = reserved.get(d);
    if (ev) {
      const near = idx.clusters.map((c) => ({ c, k: haversineKm(c.centre, { lat: ev.event.lat!, lng: ev.event.lng! }) })).sort((a, b) => a.k - b.k)[0].c;
      const km = roadKm(st.anchor, { lat: ev.event.lat!, lng: ev.event.lng! }, true);
      const ride = 2 * localMinutes(km, true);
      items.push({ kind: 'transfer', mode: 'walk_transit', from: 'hotel', to: near.id, approx_min: Math.round(ride / 2), distance_km: Math.round(km * 10) / 10 });
      items.push({ kind: 'event', event_id: ev.event.id, minutes: Math.min(EVENT_MINUTES, Math.max(60, cap - ride)) });
      fill += ride + (items[items.length - 1] as { minutes: number }).minutes; rides += 2; transit += ride;
      warnings.push({ code: 'EVENT_DAY_REPLACED_PLACES', severity: 'info', day: d, params: { event_id: ev.event.id } });
    } else if (cap > 0) {
      const tryAdd = (q: BaseState['queue'][number], extraRides: number, extraTransit: number): boolean => {
        // add as many unused places of the cluster as fit
        const free = q.places.filter((p) => !used.has(p.id));
        let added = 0;
        let local = 0;
        for (const p of free) {
          const need = p.visit_minutes + (added > 0 ? BETWEEN_PLACES_MIN : 0);
          if (fill + extraTransit + local + need > cap) continue;
          local += need; added++;
          items.push({ kind: 'place', place_id: p.id, cluster_id: q.cluster.id, minutes: p.visit_minutes });
          used.add(p.id);
        }
        if (!added) return false;
        fill += local; transit += extraTransit; rides += extraRides;
        dayClusters.push(q.cluster.id);
        return true;
      };
      const maxRides = C.max_rides_standard_day;
      const maxTransit = C.max_transit_minutes_standard_day;
      let first: BaseState['queue'][number] | null = null;
      for (const q of st.queue) {
        if (!q.places.some((p) => !used.has(p.id))) continue;
        const cost = dayCost(st.anchor, q.cluster);
        if (cost.rides + legRides > maxRides || cost.transit + legTransit > (legRides ? C.max_transit_minutes_relocation_day : maxTransit) || fill + cost.transit >= cap) {
          if (!st.left.includes(q.cluster.id) && cost.transit > maxTransit) st.left.push(q.cluster.id);
          continue;
        }
        const mark = items.length;
        if (cost.rides) items.push({ kind: 'transfer', mode: cost.mode, from: 'hotel', to: q.cluster.id, approx_min: Math.round(cost.transit / 2), distance_km: cost.km });
        if (tryAdd(q, cost.rides, cost.transit)) { first = q; break; }
        items.length = mark;
      }
      if (first) {
        // a second cluster the same day if time is left and the comfort limits hold
        const a = first;
        for (const q of st.queue) {
          if (q === a || !q.places.some((p) => !used.has(p.id))) continue;
          const c1 = dayCost(st.anchor, a.cluster);
          const hop = roadKm(a.cluster.centre, q.cluster.centre, true);
          const hopMin = localMinutes(hop, q.cluster.area === 'urban');
          const c2 = dayCost(st.anchor, q.cluster);
          const newTransit = c1.transit - (c1.rides ? c1.transit / 2 : 0) + hopMin + c2.transit / 2; // out, hop, back
          const newRides = (c1.rides ? 1 : 0) + 1 + (c2.rides ? 1 : 0);
          if (c1.rides === 0 && c2.rides === 0) continue;
          if (newRides + legRides > maxRides || newTransit + legTransit > (legRides ? C.max_transit_minutes_relocation_day : maxTransit)) continue;
          const dTransit = newTransit - (transit - legTransit);
          const mark = items.length;
          items.push({ kind: 'transfer', mode: q.cluster.mode, from: a.cluster.id, to: q.cluster.id, approx_min: hopMin, distance_km: Math.round(hop * 10) / 10 });
          if (tryAdd(q, newRides - (rides - legRides), dTransit)) break;
          items.length = mark;
        }
      }
    }

    const ratio = u.minutes ? fill / u.minutes : 0;
    days.push({
      day: d, date, base_id: st.base.base_id, kind,
      usable_from: fromMin(u.from), usable_until: fromMin(u.until), usable_minutes: u.minutes,
      fill_minutes: fill, fill_ratio: round3(ratio), rides, transit_minutes: transit,
      cluster_ids: [...new Set(dayClusters)], items,
    });
    if (kind === 'standard' && !ev && fill - transit < 300) warnings.push({ code: 'SHORT_DAY', severity: 'info', day: d });
  }

  for (const me of matchEvents(idx, brief, window)) {
    if (!days.some((d) => d.items.some((i) => i.kind === 'event' && i.event_id === me.event.id))) {
      warnings.push({ code: 'LEFT_OUT_AREA', severity: 'warn', params: { event_id: me.event.id } });
    }
  }
  for (const s of states) {
    s.base.cluster_ids = [...new Set(days.filter((x) => x.base_id === s.base.base_id).flatMap((x) => x.cluster_ids))];
    if (!s.base.cluster_ids.length) warnings.push({ code: 'NIGHTS_UNFILLED', severity: 'warn', params: { base_id: s.base.base_id } });
    for (const cid of s.left) warnings.push({ code: 'LEFT_OUT_AREA', severity: 'info', params: { cluster_id: cid, base_id: s.base.base_id } });
    const home = clusters.get(s.queue[0]?.cluster.id ?? '')?.home_hotels ?? [];
    if (s.queue.length && !home.length) warnings.push({ code: 'NO_HOME_HOTEL', severity: 'info', params: { base_id: s.base.base_id } });
  }
  if (window.short_stay) warnings.push({ code: 'SHORT_STAY', severity: 'info' });
  if (window.assumed_time) warnings.push({ code: 'ASSUMED_FLIGHT_TIME', severity: 'info' });
  if (states.length - 1 > Math.floor(window.nights / C.hotel_change_warning.per_nights) * C.hotel_change_warning.more_than_changes) {
    warnings.push({ code: 'MANY_HOTEL_CHANGES', severity: 'warn', params: { changes: states.length - 1, nights: window.nights } });
  }

  const seed = opts.seed ?? '';
  return {
    schema_version: 2,
    trip_id: `t${hashSeed(JSON.stringify([brief, window, sketch.sketch_id, seed])).toString(36).padStart(9, '0').slice(0, 9)}`,
    version: 1, created: opts.created ?? startDate, variant: sketch.sketch_id,
    window, bases: states.map((s) => s.base), days, legs, warnings,
  };
}
