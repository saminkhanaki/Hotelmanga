import test from 'node:test';
import assert from 'node:assert/strict';
import { idx, matrix, brief, windowOf } from './helpers.ts';
import { buildDataPack, checkDataPack, packIds, packTokens, calendarFlags, holidaysOf, PACK_LIMITS } from '../src/index.ts';
import type { PackIndex } from '../src/index.ts';

const pidx = idx as unknown as PackIndex;
const eligible = pidx.hotels.filter((h) => h.planner_eligible !== false);
const live = (price = 14000) => Object.fromEntries(eligible.map((h, i) => [h.id, i % 7 === 0 ? undefined : price + (i % 5) * 500]));

// the reference trip of the architecture doc: Love Live Sunshine, 12 to 26 Feb 2027, rail only, 110 USD cap
const refBrief = { ...brief('01-two-adults-tokyo'), anime_ids: ['love-live-sunshine'], culture_mix: 'equal' as const, travellers: { men: 1, women: 0, child_ages: [], pet: false },
  nightly_cap_jpy: 16500, stay_styles: ['capsule-cyberpunk', 'ryokan', 'otaku-districts'] as any, transport: 'rail_metro' as const, pace: 'relaxed' as const, side_interests: [] };
const refWin = windowOf('2027-02-12T13:45', '2027-02-26T23:30', 14);

test('reference trip: pack has flight window, usable time, rules and the stamp rally', () => {
  const p = buildDataPack({ idx: pidx, matrix, brief: refBrief, window: refWin, live: live() });
  assert.equal(p.schema, 'datapack/1');
  assert.equal(p.trip.nights, 14);
  assert.equal(p.trip.day1_usable_minutes, 21 * 60 - (13 * 60 + 45 + 150));   // lands 13:45 + 150 min, usable to 21:00
  assert.equal(p.trip.last_day_usable_minutes, 20 * 60 + 30 - 9 * 60 - 30);   // departs 23:30 - 180 min
  assert.equal(p.rules.max_fill_ratio, 0.75);
  assert.ok(p.events.some((e) => e.id === 'shizuoka-anime-model-spot-stamp-rally'), 'stamp rally must be in the pack');
  const rally = p.events.find((e) => e.id === 'shizuoka-anime-model-spot-stamp-rally')!;
  assert.equal(rally.first_day_in_trip, '2027-02-12');
  assert.equal(rally.last_day_in_trip, '2027-02-26');
  assert.ok(p.regions.some((r) => r.places.some((x) => x.anime_ids.includes('love-live-sunshine'))), 'Love Live places present');
  assert.ok(p.calendar.some((d) => d.date === '2027-02-23' && d.kind === 'holiday'), "Emperor's Birthday flagged");
  assert.ok(p.calendar.some((d) => d.date === '2027-02-11') === false, 'only days of the trip');
});

test('missing bank parts are named, not hidden: tickets and transfers empty today, venues now filled', () => {
  const p = buildDataPack({ idx: pidx, matrix, brief: refBrief, window: refWin, live: live() });
  for (const m of ['tickets', 'airport_transfers'] as const) assert.ok(p.missing.includes(m), m);
  assert.ok(!p.missing.includes('venues'), 'venues are in the bank now');
  assert.ok(p.events.every((e) => e.ticket_slot === null));
});

test('no live prices: no hotels in the pack and live_hotel_prices is listed as missing', () => {
  const p = buildDataPack({ idx: pidx, matrix, brief: refBrief, window: refWin, live: null });
  assert.ok(p.missing.includes('live_hotel_prices'));
  assert.ok(p.regions.every((r) => Object.values(r.hotels).every((l) => l.length === 0)));
});

test('hotels in the pack all have a live price and sit within 25% of the cap; link slots exist for each', () => {
  const lv = live();
  const p = buildDataPack({ idx: pidx, matrix, brief: refBrief, window: refWin, live: lv });
  const hs = p.regions.flatMap((r) => Object.values(r.hotels).flat());
  assert.ok(hs.length > 0);
  for (const h of hs) {
    assert.equal(h.nightly_jpy, lv[h.id]);
    assert.ok(h.over_cap_pct <= 25);
    assert.ok(p.link_slots.some((s) => s.slot === `hotel:${h.id}`));
  }
  for (const r of p.regions) for (const l of Object.values(r.hotels)) assert.ok(l.length <= PACK_LIMITS.hotels_per_style);
});

test('no item without an id, no URL anywhere, ids are known to packIds', () => {
  for (const [b, w] of [[refBrief, refWin], [brief('01-two-adults-tokyo'), windowOf('2027-04-02T14:10', '2027-04-12T17:40', 10)], [brief('04-family-with-children'), windowOf('2027-04-02T14:10', '2027-04-12T17:40', 10)]] as const) {
    const p = buildDataPack({ idx: pidx, matrix, brief: b, window: w, live: live() });
    assert.deepEqual(checkDataPack(p), []);
    const ids = packIds(p);
    assert.ok(ids.size > 0);
    for (const r of p.regions) assert.equal(ids.get(r.id), 'region');
    assert.ok(p.regions.length >= 1 && p.regions.length <= PACK_LIMITS.regions + 2);
  }
});

test('family trip: children are in the preferences and capsule hotels never appear', () => {
  const b = brief('04-family-with-children');
  const p = buildDataPack({ idx: pidx, matrix, brief: b, window: windowOf('2027-04-02T14:10', '2027-04-12T17:40', 10), live: live() });
  assert.ok(p.preferences.travellers.children > 0);
  const byId = new Map(pidx.hotels.map((h) => [h.id, h]));
  for (const h of p.regions.flatMap((r) => Object.values(r.hotels).flat())) { const x = byId.get(h.id)!; assert.notEqual(x.is_capsule, true); assert.notEqual(x.allows_children, false); }
});

test('deterministic: same input gives the identical pack', () => {
  const a = buildDataPack({ idx: pidx, matrix, brief: refBrief, window: refWin, live: live() });
  const b = buildDataPack({ idx: pidx, matrix, brief: refBrief, window: refWin, live: live() });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('places needing a bus, ferry or car are flagged so a rail-only rule can warn instead of silently dropping', () => {
  const p = buildDataPack({ idx: pidx, matrix, brief: refBrief, window: refWin, live: live() });
  const places = p.regions.flatMap((r) => r.places);
  assert.ok(places.some((x) => x.needs_bus_ferry_or_car), 'at least one flagged place expected on the Shizuoka trip');
});

test('token size stays in a sane range (shortlists, not whole banks)', () => {
  const p = buildDataPack({ idx: pidx, matrix, brief: refBrief, window: refWin, live: live() });
  const t = packTokens(p);
  assert.ok(t > 500 && t < 30000, `tokens ${t}`);
});

test('calendar: Japanese holidays, substitute holidays and peak periods', () => {
  const h = new Map(holidaysOf(2027).map((x) => [x.date, x.name]));
  assert.ok(h.has('2027-02-23') && h.has('2027-01-11') && h.has('2027-03-21'));
  assert.ok(h.has('2027-03-22'), 'Vernal equinox falls on a Sunday: Monday is a substitute');
  assert.ok(calendarFlags('2027-04-27', '2027-05-06').filter((d) => d.kind === 'peak').length >= 7);
  assert.deepEqual(calendarFlags('2027-06-01', '2027-06-05'), []);
});
