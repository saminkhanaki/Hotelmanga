import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspect, inspectLoop, renderNotes, MAX_ROUNDS } from '../src/index.ts';
import type { DataPack, PlanV1, PlanDay, InspectionError } from '../../packages/contract/src/index.ts';

const codes = JSON.parse(readFileSync(new URL('../../packages/contract/inspection-codes.json', import.meta.url), 'utf8'));
const place = (id: string, anime: string[], minutes: number, bus = false) => ({ id, name: id.toUpperCase(), cluster_id: 'c1', place_type: 'shrine', visit_minutes: minutes, anime_ids: anime, confidence: 'official', how_to_get_there: null, needs_bus_ferry_or_car: bus });
const hotel = (id: string, price: number, over: number) => ({ id, name: id, style: 'general', cluster_id: 'c1', nightly_jpy: price, over_cap_pct: over, score: 50, guest_score: 8, quality_class: null, slot: `hotel:${id}` });
const region = (id: string, hub: string, extra: Partial<DataPack['regions'][0]> = {}) => ({ id, hub, hub_name: hub, cluster_ids: ['c1'], score: 10, from_arrival_airport: { approx_minutes: 60, source: 'estimate' as const }, places: [], hotels: {}, venues: [], ...extra });
const makePack = (over: Partial<DataPack> = {}, pref: Partial<DataPack['preferences']> = {}): DataPack => ({
  schema: 'datapack/1',
  trip: { arrive_at: '2027-02-12T13:45', depart_at: '2027-02-16T20:00', arrival_airport: 'HND', departure_airport: 'HND', nights: 4, day1_usable_minutes: 300, last_day_usable_minutes: 300, day1_mode: 'normal', last_day_mode: 'normal' },
  preferences: { anime_ids: ['x'], culture_mix: 'equal', pace: 'balanced', transport: 'mix', nightly_cap_jpy: 16000, stay_styles: ['general', 'ryokan'], travellers: { adults: 1, children: 0, pet: false }, side_interests: [], first_trip: false, ...pref },
  rules: { max_fill_ratio: 0.75, max_bases: 2, min_nights_per_base: 2, max_rail_leg_minutes: 300, max_rides_standard_day: 3, max_transit_minutes_standard_day: 120, hotel_change_warning: '' },
  regions: [
    region('a', 'tokyo', { places: [place('a1', ['x'], 60), place('a2', ['x'], 90), place('c1', [], 60), place('big', [], 600), place('bus1', ['x'], 60, true)], hotels: { general: [hotel('hA', 15000, 0), hotel('hA2', 19000, 18.8), hotel('hA3', 21000, 31.3)] }, venues: [{ id: 'v1', name: 'V1', kind: 'cafe', cluster_id: 'c1', hours_note: null, closed_days: ['monday'], reservation_needed: null, price_band: null, why_pick: null }] }),
    region('b', 'shizuoka', { places: [place('b1', ['x'], 60)], hotels: { ryokan: [hotel('hB', 15500, 0)] } }),
    region('c', 'nagoya', { places: [] }),
  ],
  legs: [{ from_region: 'a', to_region: 'b', mode: 'rail', approx_minutes: 90, source: 'travel-matrix' }, { from_region: 'a', to_region: 'c', mode: 'rail', approx_minutes: 320, source: 'estimate' }, { from_region: 'b', to_region: 'c', mode: 'rail', approx_minutes: 60, source: 'estimate' }],
  events: [{ id: 'ev', name: 'Exhibition', kind: 'exhibition', anime_ids: ['x'], city: 'Numazu', prefecture: 'Shizuoka', venue: null, start: '2027-02-13', end: '2027-02-14', first_day_in_trip: '2027-02-13', last_day_in_trip: '2027-02-14', ticket_slot: null }],
  calendar: [], link_slots: [{ slot: 'hotel:hA', for_id: 'hA', kind: 'hotel', label: 'hA' }], missing: [], not_peer_reviewed: [], ...over,
});
const P = (ids: string[] = [], extra: Record<string, unknown> = {}) => ({ text: 'Easy visit.', place_ids: ids, venue_ids: [], event_ids: [], link_slots: [], ...extra });
const dateOf = (i: number) => new Date(Date.parse('2027-02-12T00:00:00Z') + i * 86400000).toISOString().slice(0, 10);
const day = (n: number, region = 'a', parts: Partial<Record<'morning' | 'afternoon' | 'evening', any>> = {}): PlanDay => ({ day: n, date: dateOf(n - 1), region_id: region, theme: `Day ${n}`, morning: P(), afternoon: P(), evening: P(), ...parts });
const goodDays = (): PlanDay[] => [day(1), day(2, 'a', { morning: P(['a1']), afternoon: P(['c1']) }), day(3, 'a', { morning: P(['a2']) }), day(4, 'a', { morning: P(['a2']), afternoon: P(['a1']) }), day(5)];
const plan = (over: Partial<PlanV1> = {}): PlanV1 => ({ schema: 'plan/1', overview: 'Four nights.', notes: [], bases: [{ region_id: 'a', nights: 4, style: 'general', hotel_id: 'hA', focus: 'all' }], days: goodDays(), getting_around: [], booking_checklist: [], anime_share_percent: null, ...over });
const codesOf = (p: PlanV1, pack = makePack()) => inspect(p, pack).errors.map((e) => e.code);
const find = (p: PlanV1, code: string, pack = makePack()) => inspect(p, pack).errors.find((e) => e.code === code);

test('a good plan has no errors', () => {
  const r = inspect(plan(), makePack());
  assert.deepEqual(r.errors, []);
  assert.equal(r.metrics.hotel_total_jpy, 60000);
});

test('window: day count, dates and nights', () => {
  assert.ok(codesOf(plan({ days: goodDays().slice(0, 4) })).includes('DAY_COUNT'));
  const wrongDate = goodDays(); wrongDate[2] = { ...wrongDate[2], date: '2027-03-01' };
  const e = find(plan({ days: wrongDate }), 'DATE_MISMATCH')!;
  assert.equal(e.day, 3); assert.equal(e.numbers.expected, '2027-02-14');
  const n = find(plan({ bases: [{ region_id: 'a', nights: 3, style: 'general', hotel_id: 'hA', focus: '' }] }), 'NIGHTS_MISMATCH')!;
  assert.deepEqual([n.numbers.got, n.numbers.expected], [3, 4]);
});

test('bases rule: too many bases, too few nights', () => {
  const three = plan({ bases: [{ region_id: 'a', nights: 1, style: 'general', hotel_id: 'hA', focus: '' }, { region_id: 'b', nights: 1, style: 'ryokan', hotel_id: 'hB', focus: '' }, { region_id: 'a', nights: 2, style: 'general', hotel_id: 'hA', focus: '' }] });
  assert.ok(codesOf(three).includes('BASES_RULE'));
  assert.equal(inspect(three, makePack()).errors.filter((e) => e.code === 'BASES_RULE').length >= 2, true);
});

test('unknown ids: place, hotel, venue, event, link slot, region', () => {
  const d = goodDays(); d[1] = day(2, 'a', { morning: P(['ghost-place']), afternoon: { ...P(), venue_ids: ['ghost-venue'], event_ids: ['ghost-event'], link_slots: ['ticket:ghost'] } });
  const ids = inspect(plan({ days: d }), makePack()).errors.filter((e) => e.code === 'UNKNOWN_ID').map((e) => e.numbers.id).sort();
  assert.deepEqual(ids, ['ghost-event', 'ghost-place', 'ghost-venue', 'ticket:ghost']);
  assert.equal(find(plan({ bases: [{ region_id: 'a', nights: 4, style: 'general', hotel_id: 'ghost-hotel', focus: '' }] }), 'UNKNOWN_ID')!.numbers.id, 'ghost-hotel');
  assert.ok(codesOf(plan({ bases: [{ region_id: 'zzz', nights: 4, style: 'general', hotel_id: null, focus: '' }] })).includes('UNKNOWN_ID'));
  // a hotel of another region is not accepted for this base
  assert.ok(codesOf(plan({ bases: [{ region_id: 'a', nights: 4, style: 'ryokan', hotel_id: 'hB', focus: '' }] })).includes('UNKNOWN_ID'));
});

test('hotel prices: slightly over the cap is NIGHT_OVER_CAP with real numbers, over 25% is HOTEL_OVER_LIMIT', () => {
  const over = find(plan({ bases: [{ region_id: 'a', nights: 4, style: 'general', hotel_id: 'hA2', focus: '' }] }), 'NIGHT_OVER_CAP')!;
  assert.deepEqual([over.numbers.price_jpy, over.numbers.cap_jpy, over.numbers.over_pct], [19000, 16000, 18.8]);
  assert.equal(over.night, 1);
  const lim = find(plan({ bases: [{ region_id: 'a', nights: 4, style: 'general', hotel_id: 'hA3', focus: '' }] }), 'HOTEL_OVER_LIMIT')!;
  assert.equal(lim.numbers.limit_pct, 25);
  const w = inspect(plan({ bases: [{ region_id: 'a', nights: 4, style: 'general', hotel_id: 'hA2', focus: '' }] }), makePack()).warnings;
  assert.ok(w.some((x) => x.code === 'NIGHT_ABOVE_CAP'));
});

test('no hotel for a base is a warning, not an error', () => {
  const r = inspect(plan({ bases: [{ region_id: 'a', nights: 4, style: 'general', hotel_id: null, focus: '' }] }), makePack());
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.code === 'NO_HOTEL_FOR_BASE'));
  assert.equal(r.metrics.hotel_total_jpy, null);
});

test('day over 75%: error carries the real fill and the cap', () => {
  const d = goodDays(); d[2] = day(3, 'a', { morning: P(['big']) });
  const e = find(plan({ days: d }), 'DAY_OVERFILLED')!;
  assert.equal(e.day, 3); assert.equal(e.numbers.cap_pct, 75); assert.ok(Number(e.numbers.fill_pct) > 75);
  // day 1 has only 300 usable minutes: 90 + 60 + 20 hop is 56% (fine), but 4 places is not
  const d1 = goodDays(); d1[0] = day(1, 'a', { evening: P(['a1', 'a2', 'c1', 'a1']) });
  assert.equal(find(plan({ days: d1 }), 'DAY_OVERFILLED')!.day, 1);
});

test('last day must be light when the traveller asked for a light end', () => {
  const d = goodDays(); d[4] = day(5, 'a', { morning: P(['a2']), afternoon: P(['a2']) });
  assert.equal(find(plan({ days: d }), 'LAST_DAY_NOT_LIGHT', makePack({}, { pace: 'relaxed' }))!.day, 5);
  assert.equal(find(plan({ days: d }), 'LAST_DAY_NOT_LIGHT', makePack()), undefined);
  const early = makePack(); early.trip.last_day_mode = 'early_end';
  assert.ok(find(plan({ days: d }), 'LAST_DAY_NOT_LIGHT', early));
});

test('hotel changes: more than one per 3 nights errors, a style switch the traveller asked for does not count', () => {
  const eight = makePack(); eight.trip.nights = 8; eight.trip.depart_at = '2027-02-20T20:00'; eight.rules.max_bases = 4;
  const days = Array.from({ length: 9 }, (_, i) => day(i + 1, Math.floor(i / 2) % 2 === 0 ? 'a' : 'b'));
  const row = (region: string, hotel: string, style = 'general') => ({ region_id: region, nights: 2, style, hotel_id: hotel, focus: '' });
  const hop = [row('a', 'hA'), row('b', 'hB'), row('a', 'hA'), row('b', 'hB')];
  const bad = inspect(plan({ days, bases: hop }), eight).errors.find((e) => e.code === 'MANY_HOTEL_CHANGES')!;
  assert.deepEqual([bad.numbers.changes, bad.numbers.nights, bad.numbers.allowed], [3, 8, 2]);
  // the same moves, but each one is a style switch the traveller asked for (general <-> ryokan): not counted
  const asked = [row('a', 'hA', 'general'), row('b', 'hB', 'ryokan'), row('a', 'hA', 'general'), row('b', 'hB', 'ryokan')];
  assert.equal(inspect(plan({ days, bases: asked }), eight).errors.some((e) => e.code === 'MANY_HOTEL_CHANGES'), false);
});

test('region of a day must match the base of that night, and a move needs a leg from the pack', () => {
  const four = makePack(); four.rules.max_bases = 2;
  const bases = [{ region_id: 'a', nights: 2, style: 'general', hotel_id: 'hA', focus: '' }, { region_id: 'b', nights: 2, style: 'ryokan', hotel_id: 'hB', focus: '' }];
  const days = [day(1), day(2), day(3, 'b'), day(4, 'b'), day(5, 'b')];
  const noLeg = inspect(plan({ days, bases }), four).errors.find((e) => e.code === 'MISSING_LEG')!;
  assert.deepEqual([noLeg.day, noLeg.numbers.from, noLeg.numbers.to], [3, 'a', 'b']);
  const withLeg = days.map((d) => (d.day === 3 ? { ...d, morning: P([], { travel_leg: { from_region: 'a', to_region: 'b' } }) } : d));
  assert.deepEqual(inspect(plan({ days: withLeg, bases }), four).errors, []);
  const mism = days.map((d) => (d.day === 2 ? { ...d, region_id: 'b' } : d));
  assert.ok(inspect(plan({ days: mism, bases }), four).errors.some((e) => e.code === 'REGION_MISMATCH' && e.day === 2));
});

test('legs: unknown pair, too long, estimates are warned', () => {
  const d = (leg: { from_region: string; to_region: string }) => goodDays().map((x) => (x.day === 3 ? { ...x, morning: P([], { travel_leg: leg }) } : x));
  assert.equal(find(plan({ days: d({ from_region: 'a', to_region: 'zz' }) }), 'UNKNOWN_LEG')!.day, 3);
  const long = find(plan({ days: d({ from_region: 'a', to_region: 'c' }) }), 'LEG_TOO_LONG')!;
  assert.deepEqual([long.numbers.minutes, long.numbers.max], [320, 300]);
  assert.ok(inspect(plan({ days: d({ from_region: 'b', to_region: 'c' }) }), makePack()).warnings.some((w) => w.code === 'ESTIMATED_LEG'));
  assert.ok(codesOf(plan({ getting_around: [{ from_region: 'a', to_region: 'zz', note: '' }] })).includes('UNKNOWN_LEG'));
});

test('venue closed on that weekday; event outside its dates', () => {
  // 2027-02-15 is a Monday
  const d = goodDays(); d[3] = day(4, 'a', { evening: { ...P(), venue_ids: ['v1'] } }); // 02-15
  const e = find(plan({ days: d }), 'VENUE_CLOSED')!;
  assert.deepEqual([e.day, e.numbers.weekday], [4, 'monday']);
  const ev = goodDays(); ev[3] = day(4, 'a', { morning: { ...P(), event_ids: ['ev'] } });
  assert.equal(find(plan({ days: ev }), 'DATE_MISMATCH')!.numbers.event, 'ev');
  const ok = goodDays(); ok[1] = day(2, 'a', { morning: { ...P(), event_ids: ['ev'] } }); // 02-13
  assert.equal(inspect(plan({ days: ok }), makePack()).errors.length, 0);
});

test('rail only: a bus place in the plan is an error; a bus place left out is a question, never a silent drop', () => {
  const rail = makePack({}, { transport: 'rail_metro' });
  const d = goodDays(); d[2] = day(3, 'a', { morning: P(['bus1']) });
  assert.equal(find(plan({ days: d }), 'RAIL_ONLY_VIOLATION', rail)!.numbers.place, 'bus1');
  const r = inspect(plan(), rail);
  const w = r.warnings.find((x) => x.code === 'OPTION_NEEDS_EXCLUDED_MODE')!;
  assert.match(w.text, /BUS1/); assert.match(w.suggestion, /Should I add/);
  assert.equal(inspect(plan(), makePack()).warnings.some((x) => x.code === 'OPTION_NEEDS_EXCLUDED_MODE'), false);
});

test('anime share: low share warns with the real numbers and offers another anime', () => {
  const none = goodDays().map((d) => day(d.day)); // no places at all
  const w = inspect(plan({ days: none }), makePack()).warnings.find((x) => x.code === 'ANIME_SHARE_LOW')!;
  assert.equal(w.topic, 'anime_share'); assert.equal(w.numbers.target_pct, 50); assert.equal(w.numbers.share_pct, 0);
  assert.match(w.suggestion, /another anime/);
  assert.equal(inspect(plan(), makePack()).warnings.some((x) => x.code === 'ANIME_SHARE_LOW'), false);
});

test('warnings: missing data, not peer reviewed, holidays, events', () => {
  const pack = makePack({ missing: ['venues', 'tickets'], not_peer_reviewed: ['a1'], calendar: [{ date: '2027-02-23', kind: 'holiday', name: "The Emperor's Birthday" }] });
  const w = inspect(plan(), pack).warnings.map((x) => x.code);
  for (const c of ['DATA_INCOMPLETE', 'NOT_PEER_REVIEWED', 'HOLIDAY_IN_TRIP', 'EVENT_IN_TRIP']) assert.ok(w.includes(c), c);
  assert.equal(inspect(plan(), pack).warnings.find((x) => x.code === 'EVENT_IN_TRIP')!.suggestion, 'It is not in your plan yet: should I add it?');
});

test('loop: stops at once when clean, repairs only what is wrong, and stops after 3 rounds with leftover warnings', async () => {
  let calls = 0;
  const clean = await inspectLoop(plan(), makePack(), async (p) => { calls++; return { plan: p }; });
  assert.deepEqual([clean.rounds, calls, clean.errors.length], [0, 0, 0]);

  // fixable in one round
  const overfull = goodDays(); overfull[2] = day(3, 'a', { morning: P(['big']) });
  const fixed = await inspectLoop(plan({ days: overfull }), makePack(), async (p, errs) => { calls++; assert.equal(errs[0].code, 'DAY_OVERFILLED'); return { plan: { ...p, days: p.days.map((d) => (d.day === 3 ? day(3) : d)) }, changed: [3] }; });
  assert.deepEqual([fixed.rounds, fixed.errors.length, fixed.history[0].changed], [1, 0, [3]]);

  // never fixed: exactly MAX_ROUNDS repair calls, then the leftover becomes a warning
  calls = 0;
  const stuck = await inspectLoop(plan({ days: overfull }), makePack(), async (p) => { calls++; return { plan: { ...p, overview: `try ${calls}` } }; });
  assert.equal(calls, MAX_ROUNDS); assert.equal(MAX_ROUNDS, 3);
  assert.equal(stuck.errors[0].code, 'DAY_OVERFILLED');
  const left = stuck.warnings.find((w) => w.code === 'ROUNDS_EXHAUSTED')!;
  assert.equal(left.day, 3); assert.equal(left.numbers.code, 'DAY_OVERFILLED');

  // writer returns the same plan: no point repeating
  calls = 0;
  const same = await inspectLoop(plan({ days: overfull }), makePack(), async (p) => { calls++; return { plan: p }; });
  assert.equal(calls, 1);
});

test('loop: extra checks (text lint) are fed to the repair as errors', async () => {
  const bad = plan({ overview: 'See www.x.com' });
  let seen: InspectionError[] = [];
  const res = await inspectLoop(bad, makePack(), async (p, errs) => { seen = errs; return { plan: { ...p, overview: 'Fine.' } }; }, { extra: (p) => (/www\./.test(p.overview) ? [{ code: 'TEXT_RULE', scope: 'plan', detail: 'a URL was written', numbers: {} }] : []) });
  assert.equal(seen[0].code, 'TEXT_RULE'); assert.equal(res.errors.length, 0);
});

test('notes before you go: ordered by importance, capped, with the rest counted', () => {
  const warnings = [
    { code: 'EVENT_IN_TRIP', topic: 'events_holidays' as const, text: 'e', suggestion: 's', numbers: {} }, { code: 'DATA_INCOMPLETE', topic: 'assumption' as const, text: 'd', suggestion: 's', numbers: {} },
    { code: 'ANIME_SHARE_LOW', topic: 'anime_share' as const, text: 'a', suggestion: 's', numbers: {} }, { code: 'NIGHT_ABOVE_CAP', topic: 'budget_hotel' as const, text: 'b', suggestion: 's', numbers: {} },
    { code: 'OPTION_NEEDS_EXCLUDED_MODE', topic: 'transport' as const, text: 't', suggestion: 's', numbers: {} },
  ];
  const r = renderNotes(warnings, 4);
  assert.deepEqual(r.notes.map((n) => n.topic), ['budget_hotel', 'anime_share', 'transport', 'events_holidays']);
  assert.equal(r.more, 1);
});

test('every code the inspector can emit is listed in inspection-codes.json, and every listed code is exercised in these tests', () => {
  const src = readFileSync(new URL('../src/inspector.ts', import.meta.url), 'utf8');
  const links = readFileSync(new URL('../src/links.ts', import.meta.url), 'utf8');
  const emitted = new Set([...(src + links).matchAll(/(?:err|warn|warning)\('([A-Z_]+)'/g)].map((m) => m[1]).concat(['ROUNDS_EXHAUSTED']));
  const listed = new Set([...Object.keys(codes.errors), ...Object.keys(codes.warnings)]);
  for (const c of emitted) assert.ok(listed.has(c), `${c} is emitted but not listed`);
  const dir = new URL('./', import.meta.url);
  const here = ['inspector.test.ts', 'links.test.ts'].map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  for (const c of [...listed].filter((x) => x !== 'TEXT_RULE')) assert.ok(here.includes(c), `${c} has no test`);
});
