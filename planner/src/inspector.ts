// Plan inspector and repair loop (Part 4-m18). Pure code: it checks what the writer produced against the data pack,
// returns exact errors (code, day or night, real numbers) and honest warnings, and runs at most three repair rounds.
import type { DataPack, PackPlace, PlanV1, PlanDay, PlanPart, InspectionError, InspectionWarning, InspectionTopic } from '../../packages/contract/src/index.ts';
import { C, addDays, toMin } from './time.ts';
import { OVER_CAP_MAX } from './hotel-weights.ts';

export const MAX_ROUNDS = 3;
/** Rough minutes the inspector assumes for things the pack has no duration for. Documented here, in one place. */
export const ASSUMED = { venue_minutes: 60, event_minutes: 150, local_hop_minutes: 20 } as const;
/** Share of the trip's parts that should be anime, by what the traveller asked for; warn when the plan is more than TOLERANCE below. */
export const ANIME_TARGET = { anime_only: 0.9, mostly_anime: 0.7, equal: 0.5 } as const;
export const ANIME_TOLERANCE = 0.1;
/** The last day counts as light up to this share of its usable time. */
export const LIGHT_LAST_DAY = 0.5;
const PARTS = ['morning', 'afternoon', 'evening'] as const;

export interface Inspection { errors: InspectionError[]; warnings: InspectionWarning[]; metrics: { fill: Record<number, number>; anime_share: number | null; hotel_total_jpy: number | null } }

const r1 = (x: number) => Math.round(x * 10) / 10;
const err = (code: string, scope: InspectionError['scope'], detail: string, numbers: InspectionError['numbers'] = {}, where: { day?: number; night?: number } = {}): InspectionError => ({ code, scope, detail, numbers, ...where });
const warn = (code: string, topic: InspectionTopic, text: string, suggestion: string, numbers: InspectionWarning['numbers'] = {}, day?: number): InspectionWarning => ({ code, topic, text, suggestion, numbers, ...(day ? { day } : {}) });

function indexPack(pack: DataPack) {
  const regions = new Map(pack.regions.map((r) => [r.id, r]));
  const places = new Map<string, PackPlace>(); const hotels = new Map<string, { regionId: string; price: number; over: number }>();
  const venues = new Map<string, { closed: string[]; regionId: string }>(); const events = new Map(pack.events.map((e) => [e.id, e]));
  for (const r of pack.regions) {
    for (const p of r.places) places.set(p.id, p);
    for (const hs of Object.values(r.hotels)) for (const h of hs) hotels.set(h.id, { regionId: r.id, price: h.nightly_jpy, over: h.over_cap_pct });
    for (const v of r.venues) venues.set(v.id, { closed: v.closed_days, regionId: r.id });
  }
  const legs = new Map<string, { minutes: number; source: string }>();
  for (const l of pack.legs) { legs.set(`${l.from_region}>${l.to_region}`, { minutes: l.approx_minutes, source: l.source }); legs.set(`${l.to_region}>${l.from_region}`, { minutes: l.approx_minutes, source: l.source }); }
  return { regions, places, hotels, venues, events, legs };
}

function usableOf(pack: DataPack, day: number): number {
  if (day === 1) return pack.trip.day1_usable_minutes;
  if (day === pack.trip.nights + 1) return pack.trip.last_day_usable_minutes;
  return toMin(C.usable_day.until) - toMin(C.usable_day.from);
}
const weekday = (date: string) => ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(`${date}T00:00:00Z`).getUTCDay()];
const partsOf = (d: PlanDay): PlanPart[] => PARTS.map((p) => d[p]);

const MISSING_TEXT: Record<string, string> = {
  live_hotel_prices: 'Live hotel prices were not available, so no hotel could be chosen from our bank.',
  venues: 'Our restaurant, cafe and bar list is still empty for this area, so food and nightlife are left open.',
  tickets: 'Our ticket links are not filled in yet, so there are no ticket buttons.',
  airport_transfers: 'Our airport-transfer data is not filled in yet.',
  events: 'Our event list has nothing for your anime on these dates.',
};

/** Check one written plan against its data pack. Pure and deterministic. */
export function inspect(plan: PlanV1, pack: DataPack): Inspection {
  const errors: InspectionError[] = []; const warnings: InspectionWarning[] = [];
  const ix = indexPack(pack);
  const nights = pack.trip.nights;
  const first = pack.trip.arrive_at.slice(0, 10);
  const pref = pack.preferences;
  const cap = pref.nightly_cap_jpy;

  // ---- locked flight window: day count, dates, nights
  if (plan.days.length !== nights + 1) errors.push(err('DAY_COUNT', 'plan', `${plan.days.length} days written for ${nights} nights`, { days: plan.days.length, expected: nights + 1 }));
  plan.days.forEach((d, i) => { if (d.date !== addDays(first, i) || d.day !== i + 1) errors.push(err('DATE_MISMATCH', 'day', `day ${d.day} has date ${d.date}, expected ${addDays(first, i)}`, { expected: addDays(first, i), got: d.date }, { day: d.day })); });
  const nightsSum = plan.bases.reduce((s, b) => s + b.nights, 0);
  if (nightsSum !== nights) errors.push(err('NIGHTS_MISMATCH', 'bases', `bases add up to ${nightsSum} nights, the trip has ${nights}`, { got: nightsSum, expected: nights }));
  if (plan.bases.length > pack.rules.max_bases) errors.push(err('BASES_RULE', 'bases', `${plan.bases.length} bases, at most ${pack.rules.max_bases}`, { bases: plan.bases.length, max: pack.rules.max_bases }));
  plan.bases.forEach((b, i) => { if (b.nights < pack.rules.min_nights_per_base && plan.bases.length > 1) errors.push(err('BASES_RULE', 'bases', `base ${i + 1} has ${b.nights} nights, at least ${pack.rules.min_nights_per_base}`, { nights: b.nights, min: pack.rules.min_nights_per_base }, { night: plan.bases.slice(0, i).reduce((s, x) => s + x.nights, 0) + 1 })); });

  // ---- bases: ids, hotels, prices, hotel changes
  let night = 1; let hotelTotal = 0; let priced = true;
  const nightRegion: string[] = [];
  plan.bases.forEach((b) => {
    const startNight = night;
    for (let k = 0; k < b.nights; k++) nightRegion.push(b.region_id);
    night += b.nights;
    if (!ix.regions.has(b.region_id)) { errors.push(err('UNKNOWN_ID', 'bases', `region ${b.region_id} is not in the data pack`, { id: b.region_id }, { night: startNight })); return; }
    if (b.hotel_id == null) { warnings.push(warn('NO_HOTEL_FOR_BASE', 'budget_hotel', `No hotel from our bank fits ${ix.regions.get(b.region_id)!.hub_name} for nights ${startNight} to ${startNight + b.nights - 1}.`, 'Do you want an area search link there, or a different base?', { night: startNight, nights: b.nights })); priced = false; return; }
    const h = ix.hotels.get(b.hotel_id);
    if (!h || h.regionId !== b.region_id) { errors.push(err('UNKNOWN_ID', 'bases', `hotel ${b.hotel_id} is not listed for region ${b.region_id} in the data pack`, { id: b.hotel_id }, { night: startNight })); priced = false; return; }
    hotelTotal += h.price * b.nights;
    if (cap != null && h.price > cap) {
      const over = (h.price - cap) / cap;
      if (over > OVER_CAP_MAX + 1e-9) errors.push(err('HOTEL_OVER_LIMIT', 'bases', `night ${startNight}: ${h.price} yen is ${r1(over * 100)}% over the cap of ${cap}, limit is 25%`, { price_jpy: h.price, cap_jpy: cap, over_pct: r1(over * 100), limit_pct: 25 }, { night: startNight }));
      else errors.push(err('NIGHT_OVER_CAP', 'bases', `night ${startNight}: ${h.price} yen is ${r1(over * 100)}% over the cap of ${cap}`, { price_jpy: h.price, cap_jpy: cap, over_pct: r1(over * 100) }, { night: startNight }));
    }
  });
  // hotel changes: a change caused by the traveller's own style switch does not count
  let changes = 0;
  for (let i = 1; i < plan.bases.length; i++) {
    const a = plan.bases[i - 1]; const b = plan.bases[i];
    const switchedStyle = a.style !== b.style && pref.stay_styles.includes(a.style) && pref.stay_styles.includes(b.style);
    if (!switchedStyle && (a.hotel_id !== b.hotel_id || a.region_id !== b.region_id)) changes++;
  }
  const allowed = Math.max(1, Math.floor(nights / C.hotel_change_warning.per_nights) * C.hotel_change_warning.more_than_changes);
  if (changes > allowed) errors.push(err('MANY_HOTEL_CHANGES', 'bases', `${changes} hotel changes in ${nights} nights, at most ${allowed} (changes the traveller asked for by style do not count)`, { changes, nights, allowed }));

  // ---- days
  const fill: Record<number, number> = {};
  const animeSet = new Set(pref.anime_ids);
  let animeParts = 0; let totalParts = 0;
  const usedPlaces = new Set<string>();
  plan.days.forEach((d, i) => {
    const day = d.day;
    if (!ix.regions.has(d.region_id)) errors.push(err('UNKNOWN_ID', 'day', `day ${day}: region ${d.region_id} is not in the data pack`, { id: d.region_id }, { day }));
    else if (i < nights && nightRegion[i] && nightRegion[i] !== d.region_id) errors.push(err('REGION_MISMATCH', 'day', `day ${day}: sleeps in ${nightRegion[i]} according to the bases table, but the day says ${d.region_id}`, { bases: nightRegion[i], day_region: d.region_id }, { day }));
    let minutes = 0; let items = 0;
    for (const p of PARTS) {
      const part = d[p];
      let hasAnime = false;
      for (const id of part.place_ids) {
        const pl = ix.places.get(id);
        if (!pl) { errors.push(err('UNKNOWN_ID', 'day', `day ${day}: place ${id} is not in the data pack`, { id }, { day })); continue; }
        usedPlaces.add(id); minutes += pl.visit_minutes; items++;
        if (pl.anime_ids.some((a) => animeSet.has(a))) hasAnime = true;
        if (pref.transport === 'rail_metro' && pl.needs_bus_ferry_or_car) errors.push(err('RAIL_ONLY_VIOLATION', 'day', `day ${day}: ${pl.name} needs a bus, ferry or car but the traveller wants rail and metro only`, { place: id }, { day }));
      }
      for (const id of part.venue_ids) {
        const v = ix.venues.get(id);
        if (!v) { errors.push(err('UNKNOWN_ID', 'day', `day ${day}: venue ${id} is not in the data pack`, { id }, { day })); continue; }
        minutes += ASSUMED.venue_minutes; items++;
        if (v.closed.map((x) => x.toLowerCase()).includes(weekday(d.date))) errors.push(err('VENUE_CLOSED', 'day', `day ${day} is a ${weekday(d.date)}: venue ${id} is closed on ${weekday(d.date)}s`, { venue: id, weekday: weekday(d.date) }, { day }));
      }
      for (const id of part.event_ids) {
        const e = ix.events.get(id);
        if (!e) { errors.push(err('UNKNOWN_ID', 'day', `day ${day}: event ${id} is not in the data pack`, { id }, { day })); continue; }
        minutes += ASSUMED.event_minutes; items++;
        if (d.date < e.first_day_in_trip || d.date > e.last_day_in_trip) errors.push(err('DATE_MISMATCH', 'day', `day ${day} (${d.date}): event ${id} runs ${e.first_day_in_trip} to ${e.last_day_in_trip} inside the trip`, { event: id, first: e.first_day_in_trip, last: e.last_day_in_trip }, { day }));
        if (e.anime_ids.some((a) => animeSet.has(a))) hasAnime = true;
      }
      for (const s of part.link_slots) if (!pack.link_slots.some((x) => x.slot === s)) errors.push(err('UNKNOWN_ID', 'day', `day ${day}: link slot ${s} is not in the data pack`, { id: s }, { day }));
      if (part.travel_leg) {
        const l = ix.legs.get(`${part.travel_leg.from_region}>${part.travel_leg.to_region}`);
        if (!l) errors.push(err('UNKNOWN_LEG', 'day', `day ${day}: no leg ${part.travel_leg.from_region} to ${part.travel_leg.to_region} in the data pack`, { from: part.travel_leg.from_region, to: part.travel_leg.to_region }, { day }));
        else {
          minutes += l.minutes;
          if (l.minutes > pack.rules.max_rail_leg_minutes) errors.push(err('LEG_TOO_LONG', 'day', `day ${day}: leg takes ${l.minutes} min, maximum ${pack.rules.max_rail_leg_minutes}`, { minutes: l.minutes, max: pack.rules.max_rail_leg_minutes }, { day }));
          if (l.source === 'estimate') warnings.push(warn('ESTIMATED_LEG', 'transport', `The ${l.minutes} minute trip on day ${day} is an estimate, not a timetable figure.`, 'Check the exact time in your rail app the day before.', { minutes: l.minutes }, day));
        }
      }
      if (day > 1 && day < nights + 1) { totalParts++; if (hasAnime) animeParts++; }
    }
    if (items > PARTS.length) minutes += (items - PARTS.length) * ASSUMED.local_hop_minutes; // local hops between visits
    const usable = Math.max(1, usableOf(pack, day));
    fill[day] = r1((100 * minutes) / usable);
    if (fill[day] > C.max_fill_ratio * 100 + 1e-9) errors.push(err('DAY_OVERFILLED', 'day', `day ${day}: ${fill[day]}% full, cap ${C.max_fill_ratio * 100}%`, { fill_pct: fill[day], cap_pct: C.max_fill_ratio * 100 }, { day }));
    if (i > 0) { // a moved base needs a leg
      const prev = plan.days[i - 1];
      if (prev.region_id !== d.region_id && ix.regions.has(prev.region_id) && ix.regions.has(d.region_id)) {
        const stated = partsOf(d).some((p) => p.travel_leg && ((p.travel_leg.from_region === prev.region_id && p.travel_leg.to_region === d.region_id) || (p.travel_leg.from_region === d.region_id && p.travel_leg.to_region === prev.region_id)));
        if (!stated) errors.push(err('MISSING_LEG', 'day', `day ${day}: moves from ${prev.region_id} to ${d.region_id} without a travel leg`, { from: prev.region_id, to: d.region_id }, { day }));
      }
    }
  });
  const lastDay = plan.days.find((d) => d.day === nights + 1);
  const wantsLight = pack.trip.last_day_mode !== 'normal' || pref.pace === 'relaxed';
  if (lastDay && wantsLight && (fill[lastDay.day] ?? 0) > LIGHT_LAST_DAY * 100) errors.push(err('LAST_DAY_NOT_LIGHT', 'day', `last day ${lastDay.day} is ${fill[lastDay.day]}% full, a light end means at most ${LIGHT_LAST_DAY * 100}%`, { fill_pct: fill[lastDay.day], limit_pct: LIGHT_LAST_DAY * 100 }, { day: lastDay.day }));
  for (const g of plan.getting_around) if (!ix.legs.has(`${g.from_region}>${g.to_region}`)) errors.push(err('UNKNOWN_LEG', 'plan', `getting_around lists ${g.from_region} to ${g.to_region}, which is not in the data pack`, { from: g.from_region, to: g.to_region }));
  for (const c of plan.booking_checklist) if (!pack.link_slots.some((x) => x.slot === c.slot)) errors.push(err('UNKNOWN_ID', 'plan', `booking checklist uses unknown slot ${c.slot}`, { id: c.slot }));

  // ---- warnings for the traveller (not errors the writer can fix)
  const share = totalParts ? animeParts / totalParts : null;
  const target = ANIME_TARGET[pref.culture_mix as keyof typeof ANIME_TARGET];
  if (pref.anime_ids.length && share != null && target != null && share < target - ANIME_TOLERANCE) {
    const animeMinutes = pack.regions.flatMap((r) => r.places).filter((p) => p.anime_ids.some((a) => animeSet.has(a))).reduce((s, p) => s + p.visit_minutes, 0);
    const daysOfPlaces = r1(animeMinutes / (usableOf(pack, 2) * C.max_fill_ratio));
    warnings.push(warn('ANIME_SHARE_LOW', 'anime_share', `Your plan is about ${Math.round(share * 100)}% anime, below the ${Math.round(target * 100)}% you asked for: our bank has only about ${daysOfPlaces} days of places for your anime.`, 'Tell me another anime to add, and I will raise the share.', { share_pct: Math.round(share * 100), target_pct: Math.round(target * 100), days_of_places: daysOfPlaces }));
  }
  if (pref.transport === 'rail_metro') {
    const seen = new Set<string>();
    const dropped = pack.regions.flatMap((r) => r.places).filter((p) => p.needs_bus_ferry_or_car && p.anime_ids.some((a) => animeSet.has(a)) && !usedPlaces.has(p.id) && !seen.has(p.id) && seen.add(p.id)).slice(0, 3);
    if (dropped.length) warnings.push(warn('OPTION_NEEDS_EXCLUDED_MODE', 'transport', `${dropped.map((p) => p.name).join(', ')} need${dropped.length === 1 ? 's' : ''} a local bus, ferry or car, which you excluded, so ${dropped.length === 1 ? 'it is' : 'they are'} not in the plan.`, 'Should I add them with a local bus or ferry?', { places: dropped.map((p) => p.id).join(',') }));
  }
  if (cap != null) for (const b of plan.bases) { const h = b.hotel_id ? ix.hotels.get(b.hotel_id) : null; if (h && h.price > cap) warnings.push(warn('NIGHT_ABOVE_CAP', 'budget_hotel', `${b.hotel_id} costs about ${h.price} yen a night, ${h.over}% above your cap of ${cap}.`, 'Do you want a cheaper hotel or a slightly higher cap?', { price_jpy: h.price, cap_jpy: cap, over_pct: h.over })); }
  for (const m of pack.missing) warnings.push(warn('DATA_INCOMPLETE', 'assumption', MISSING_TEXT[m] ?? `Part of our data (${m}) is still empty for this trip.`, 'Say so if this matters most to you: I can search the web for it, labelled as unverified.', { part: m }));
  if (pack.not_peer_reviewed.length) warnings.push(warn('NOT_PEER_REVIEWED', 'assumption', `${pack.not_peer_reviewed.length} item(s) come from rows nobody on our side has verified yet (Not peer reviewed).`, 'Treat them as suggestions and check them before booking.', { count: pack.not_peer_reviewed.length }));
  for (const c of pack.calendar) if (c.kind === 'holiday' || plan.days.some((d) => d.date === c.date)) warnings.push(warn('HOLIDAY_IN_TRIP', 'events_holidays', `${c.date}: ${c.name}.`, 'Expect closures or crowds that day; book transport and tickets early.', { date: c.date }));
  for (const e of pack.events) warnings.push(warn('EVENT_IN_TRIP', 'events_holidays', `${e.name} runs ${e.start} to ${e.end}${e.ticket_slot ? '' : ' (no ticket link in our bank yet)'}.`, plan.days.some((d) => partsOf(d).some((p) => p.event_ids.includes(e.id))) ? 'It is in your plan.' : 'It is not in your plan yet: should I add it?', { event: e.id }));
  return { errors, warnings, metrics: { fill, anime_share: share, hotel_total_jpy: priced ? hotelTotal : null } };
}

export interface LoopResult { plan: PlanV1; rounds: number; errors: InspectionError[]; warnings: InspectionWarning[]; metrics: Inspection['metrics']; history: { round: number; errors: InspectionError[]; changed: number[] }[] }
export type RepairFn = (plan: PlanV1, errors: InspectionError[]) => Promise<{ plan: PlanV1; changed?: number[] }>;

/** Inspect, send the errors to `repair`, repeat; after MAX_ROUNDS the leftover errors turn into warnings. `extra` adds checks that live elsewhere (the text lint). */
export async function inspectLoop(plan: PlanV1, pack: DataPack, repair: RepairFn, opts: { maxRounds?: number; extra?: (plan: PlanV1) => InspectionError[] } = {}): Promise<LoopResult> {
  const max = opts.maxRounds ?? MAX_ROUNDS;
  const run = (p: PlanV1) => { const i = inspect(p, pack); return { ...i, errors: [...i.errors, ...(opts.extra?.(p) ?? [])] }; };
  let cur = plan; let res = run(cur); let rounds = 0;
  const history: LoopResult['history'] = [];
  while (res.errors.length && rounds < max) {
    rounds++;
    const out = await repair(cur, res.errors);
    history.push({ round: rounds, errors: res.errors, changed: out.changed ?? [] });
    const same = JSON.stringify(out.plan) === JSON.stringify(cur);
    cur = out.plan; res = run(cur);
    if (same) break; // the writer changed nothing: more rounds would repeat
  }
  const warnings = [...res.warnings];
  for (const e of res.errors) warnings.push(warn('ROUNDS_EXHAUSTED', topicOf(e.code), `${e.detail}.`, 'I could not fix this one automatically; please check it or tell me how you want it changed.', { code: e.code, ...(e.day ? { day: e.day } : {}), ...(e.night ? { night: e.night } : {}), ...e.numbers }, e.day));
  return { plan: cur, rounds, errors: res.errors, warnings, metrics: res.metrics, history };
}

function topicOf(code: string): InspectionTopic {
  if (['NIGHT_OVER_CAP', 'HOTEL_OVER_LIMIT', 'MANY_HOTEL_CHANGES', 'NIGHTS_MISMATCH', 'BASES_RULE'].includes(code)) return 'budget_hotel';
  if (['UNKNOWN_LEG', 'MISSING_LEG', 'LEG_TOO_LONG', 'RAIL_ONLY_VIOLATION'].includes(code)) return 'transport';
  if (code === 'VENUE_CLOSED') return 'events_holidays';
  return 'assumption';
}

const ORDER: InspectionTopic[] = ['budget_hotel', 'anime_share', 'transport', 'events_holidays', 'assumption'];
export interface RenderedNote { topic: InspectionTopic; code: string; day?: number; text: string; suggestion: string }
/** Notes before you go: warnings ordered by importance (budget and hotel, anime share, transport, events and holidays, assumptions), at most `limit`. */
export function renderNotes(warnings: InspectionWarning[], limit = 7): { notes: RenderedNote[]; more: number } {
  const sorted = warnings.map((w, i) => ({ w, i })).sort((a, b) => ORDER.indexOf(a.w.topic) - ORDER.indexOf(b.w.topic) || a.i - b.i).map((x) => x.w);
  const notes = sorted.slice(0, limit).map((w) => ({ topic: w.topic, code: w.code, ...(w.day ? { day: w.day } : {}), text: w.text, suggestion: w.suggestion }));
  return { notes, more: Math.max(0, sorted.length - limit) };
}
