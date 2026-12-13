import type { LockedWindow, PlannerIndex, Skeleton, TravelMatrix } from './types.ts';
import { C, addDays, daysBetween } from './time.ts';
import { roadKm } from './geo.ts';
import { matchEvents } from './scoring.ts';
import type { Brief } from './types.ts';

export interface Problem { rule: string; day?: number; detail: string }

/** Returns the list of broken rules; an empty list means the skeleton is valid (4-m1 step 5). */
export function validateSkeleton(sk: Skeleton, idx: PlannerIndex, brief?: Brief): Problem[] {
  const out: Problem[] = [];
  const w: LockedWindow = sk.window;
  const places = new Set(idx.locations.map((p) => p.id));
  const clusters = new Set(idx.clusters.map((c) => c.id));
  const events = new Set(idx.events.map((e) => e.id));
  const nightsSum = sk.bases.reduce((s, b) => s + b.nights, 0);
  if (nightsSum !== w.nights) out.push({ rule: 'nights', detail: `bases cover ${nightsSum} nights, window has ${w.nights}` });
  if (sk.days.length !== w.nights + 1) out.push({ rule: 'day-count', detail: `${sk.days.length} days for ${w.nights} nights` });
  const first = w.arrive_at.slice(0, 10);
  if (sk.days[0]?.date !== first) out.push({ rule: 'first-date', detail: 'day 1 is not the arrival date' });
  if (sk.days.at(-1)?.date !== w.depart_at.slice(0, 10)) out.push({ rule: 'last-date', detail: 'last day is not the departure date' });
  if (daysBetween(first, w.depart_at.slice(0, 10)) !== w.nights) out.push({ rule: 'window', detail: 'window dates and nights disagree' });
  const seen = new Set<string>();
  for (const d of sk.days) {
    if (d.date !== addDays(first, d.day - 1)) out.push({ rule: 'date', day: d.day, detail: 'date does not follow the previous day' });
    if (d.fill_ratio > C.max_fill_ratio + 1e-9) out.push({ rule: 'fill-cap', day: d.day, detail: `fill ${d.fill_ratio} over ${C.max_fill_ratio}` });
    const relocation = d.kind === 'relocation';
    if (!relocation && d.kind !== 'arrival' && d.kind !== 'departure') {
      if (d.rides > C.max_rides_standard_day) out.push({ rule: 'rides', day: d.day, detail: `${d.rides} rides` });
      if (d.transit_minutes > C.max_transit_minutes_standard_day) out.push({ rule: 'transit', day: d.day, detail: `${d.transit_minutes} min in transit` });
    } else if (d.transit_minutes > C.max_transit_minutes_relocation_day) {
      out.push({ rule: 'transit', day: d.day, detail: `${d.transit_minutes} min in transit on a relocation day` });
    }
    for (const it of d.items) {
      if (it.kind === 'place') {
        if (!places.has(it.place_id)) out.push({ rule: 'id', day: d.day, detail: `unknown place ${it.place_id}` });
        if (!clusters.has(it.cluster_id)) out.push({ rule: 'id', day: d.day, detail: `unknown cluster ${it.cluster_id}` });
        if (seen.has(it.place_id)) out.push({ rule: 'repeat', day: d.day, detail: `${it.place_id} appears twice` });
        seen.add(it.place_id);
      } else if (it.kind === 'event' && !events.has(it.event_id)) {
        out.push({ rule: 'id', day: d.day, detail: `unknown event ${it.event_id}` });
      }
    }
  }
  for (const l of sk.legs) if (l.approx_hours > 5) out.push({ rule: 'rail-leg', detail: `${l.from_base} to ${l.to_base} takes ${l.approx_hours} h` });
  if (brief) {
    for (const me of matchEvents(idx, brief, w)) {
      const covered = sk.days.some((d) => d.items.some((i) => i.kind === 'event' && i.event_id === me.event.id));
      const admitted = sk.warnings.some((x) => x.code === 'LEFT_OUT_AREA' && x.params?.event_id === me.event.id);
      if (!covered && !admitted) {
        const nearBase = sk.bases.some((b) => b.cluster_ids.length >= 0 && idx.clusters.some((c) => b.cluster_ids.includes(c.id) && roadKm(c.centre, { lat: me.event.lat!, lng: me.event.lng! }, true) <= 24));
        out.push({ rule: 'event-city', detail: `${me.event.id} is in the trip window but not on any day${nearBase ? '' : ' and no base is near it'}` });
      }
    }
  }
  return out;
}
