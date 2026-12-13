import type { PlannerIndex, Skeleton, SkeletonDay } from './types.ts';

/** Plain English one-liners per day, so a plan exists with no LLM (4-m1 step 6). Names come only from the index. */
export function templateNotes(sk: Skeleton, idx: PlannerIndex): Record<number, string> {
  const places = new Map(idx.locations.map((p) => [p.id, p.name_en]));
  const events = new Map(idx.events.map((e) => [e.id, e.name]));
  const out: Record<number, string> = {};
  for (const d of sk.days) out[d.day] = dayNote(d, places, events);
  return out;
}

function dayNote(d: SkeletonDay, places: Map<string, string>, events: Map<string, string>): string {
  const names = d.items.flatMap((i) => (i.kind === 'place' ? [places.get(i.place_id) ?? i.place_id] : i.kind === 'event' ? [events.get(i.event_id) ?? i.event_id] : []));
  const head = d.kind === 'arrival' ? 'Arrival day' : d.kind === 'departure' ? 'Departure day' : d.kind === 'relocation' ? 'Moving day' : `Day ${d.day}`;
  const move = d.kind === 'relocation' ? ' You change base today, so the day is kept light.' : '';
  if (!names.length) return `${head}: no visits planned; time to rest, eat and wander near the hotel.${move}`;
  return `${head}: ${names.join(', ')}.${move}`;
}
