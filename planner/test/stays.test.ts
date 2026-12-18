import test from 'node:test';
import assert from 'node:assert/strict';
import { idx, matrix, brief, windowOf } from './helpers.ts';
import { allocateStays, passesTravellerRules, filterByBudget, nightlyJpy, qualityClassOf, candidatesFor, proposeHotel, alternatives, nextAlternative, confirmStay, allConfirmed, buildSketches, buildSkeleton } from '../src/index.ts';
import type { StayHotel } from '../src/index.ts';

const hotels = idx.hotels as unknown as StayHotel[];
const mkBase = (id: string, nights: number, ci: string) => ({ base_id: id, city_key: 'X', nights, check_in: ci, check_out: '', cluster_ids: ['c005'] });
const H = (id: string, extra: Partial<StayHotel> = {}): StayHotel => ({ id, categories: ['general'], nightly_usd_min: 16000 / 150, base_score: { total: 50 }, clusters: [{ cluster_id: 'c005', role: 'home', distance_km: 1 }], ...extra });
const adults = { ...brief('01-two-adults-tokyo') };

test('allocateStays: one style over two bases gives two stays and one change', () => {
  const p = allocateStays([mkBase('b1', 5, '2027-04-02'), mkBase('b2', 5, '2027-04-07')], ['general']);
  assert.equal(p.stays.length, 2);
  assert.equal(p.hotel_changes, 1);
  assert.equal(p.stays.reduce((s, x) => s + x.nights, 0), 10);
  assert.deepEqual(p.stays.map((s) => [s.check_in, s.check_out]), [['2027-04-02', '2027-04-07'], ['2027-04-07', '2027-04-12']]);
});

test('allocateStays: two styles split nights; a hint takes the last nights', () => {
  const p = allocateStays([mkBase('b1', 10, '2027-04-02')], ['capsule-cyberpunk', 'ryokan'], [{ category: 'general', nights: 2 }]);
  assert.deepEqual(p.stays.map((s) => [s.category, s.nights]), [['capsule-cyberpunk', 4], ['ryokan', 4], ['general', 2]]);
  assert.equal(p.hotel_changes, 2);
});

test('allocateStays warns when changes exceed one per 3 nights', () => {
  const p = allocateStays([mkBase('b1', 3, '2027-04-02'), mkBase('b2', 3, '2027-04-05'), mkBase('b3', 3, '2027-04-08')], ['general', 'ryokan', 'capsule-cyberpunk']);
  assert.ok(p.warnings.some((w) => w.code === 'MANY_HOTEL_CHANGES') === (p.hotel_changes > 3));
  const q = allocateStays([mkBase('b1', 4, '2027-04-02')], ['general', 'ryokan', 'capsule-cyberpunk'], [{ category: 'general', nights: 1 }]);
  assert.ok(q.warnings.some((w) => w.code === 'MANY_HOTEL_CHANGES'));
});

test('children: capsule and allows_children=false are blocked, unknown warns', () => {
  const b = { ...adults, travellers: { men: 1, women: 1, child_ages: [6], pet: false } };
  assert.equal(passesTravellerRules(H('a', { is_capsule: true }), b).ok, false);
  assert.equal(passesTravellerRules(H('b', { categories: ['capsule-cyberpunk'] }), b).ok, false);
  assert.equal(passesTravellerRules(H('c', { allows_children: false }), b).ok, false);
  const u = passesTravellerRules(H('d'), b);
  assert.equal(u.ok, true);
  assert.deepEqual(u.warnings, ['CAPSULE_CHILDREN_UNKNOWN']);
  assert.deepEqual(passesTravellerRules(H('e', { allows_children: true }), b).warnings, []);
});

test('pets: only pet_friendly = true (unknown counts as no)', () => {
  const b = { ...adults, travellers: { men: 1, women: 1, child_ages: [], pet: true } };
  assert.equal(passesTravellerRules(H('a'), b).ok, false);
  assert.equal(passesTravellerRules(H('a', { pet_friendly: false }), b).ok, false);
  assert.equal(passesTravellerRules(H('a', { pet_friendly: true }), b).ok, true);
});

test('gender policy: women-only only for all-women groups, mixed groups see mixed only', () => {
  const women = { ...adults, travellers: { men: 0, women: 2, child_ages: [], pet: false } };
  const mixed = adults;
  assert.equal(passesTravellerRules(H('w', { gender_policy: 'women-only' }), women).ok, true);
  assert.equal(passesTravellerRules(H('w', { gender_policy: 'women-only' }), mixed).ok, false);
  assert.equal(passesTravellerRules(H('m', { gender_policy: 'men-only' }), women).ok, false);
  assert.equal(passesTravellerRules(H('x', { gender_policy: 'mixed' }), mixed).ok, true);
  assert.equal(passesTravellerRules(H('c', { closed: true }), mixed).ok, false);
});

test('budget filter: hidden dropped, slightly_over kept with flag, no price kept as unknown', () => {
  const hs = [H('cheap', { nightly_usd_min: 50 }), H('mid', { nightly_usd_min: 100 }), H('lux', { nightly_usd_min: 400 }), H('noprice', { nightly_usd_min: undefined })];
  const r = filterByBudget(hs, 16000);
  assert.deepEqual(r.map((x) => [x.hotel.id, x.fit]), [['cheap', 'ok'], ['mid', 'ok'], ['noprice', 'ok']]);
  const r2 = filterByBudget([H('x', { nightly_usd_min: 120, nightly_usd_max: 120 })], 16000);
  assert.equal(r2[0].fit, 'slightly_over'); // 18000 yen is within +25%
  assert.equal(filterByBudget(hs, null).length, 4);
});

test('nightlyJpy: only the stored USD range prices a hotel; there is no price band any more', () => {
  assert.deepEqual(nightlyJpy(H('a', { nightly_usd_min: 100, nightly_usd_max: 120 })), { jpy: 16500, kind: 'estimate' });
  assert.deepEqual(nightlyJpy(H('b', { nightly_usd_min: undefined })), { jpy: null, kind: 'unknown' });
  assert.deepEqual(nightlyJpy({ ...H('c', { nightly_usd_min: undefined }), price_band: 'luxury' } as any), { jpy: null, kind: 'unknown' });
});

test('quality_class: empty, null, missing or unknown text all read as null; valid values pass', () => {
  for (const q of [undefined, null, '', '  ', 'premium', 'unknown']) assert.equal(qualityClassOf(H('q', { quality_class: q as any })), null);
  for (const q of ['budget', 'mid', 'prime', 'luxury'] as const) assert.equal(qualityClassOf(H('q', { quality_class: q })), q);
  // a hotel with no quality_class is still offered and ranked
  assert.deepEqual(candidatesFor(stay, ['c005'], [H('plain'), H('rated', { quality_class: 'prime' })], adults).map((x) => x.hotel.id).sort(), ['plain', 'rated']);
});

const stay = { stay_id: 's1', base_id: 'b1', category: 'general' as const, nights: 3, check_in: '2027-04-02', check_out: '2027-04-05', status: 'planned' as const, hotel_id: null };

test('proposeHotel gives one card, best score first, with a server book_ref and no alternatives', () => {
  const hs = [H('low', { base_score: { total: 20 } }), H('high', { base_score: { total: 80 } }), H('other', { categories: ['ryokan'] })];
  const c = candidatesFor(stay, ['c005'], hs, adults);
  assert.deepEqual(c.map((x) => x.hotel.id), ['high', 'low']);
  const p = proposeHotel(stay, c, 'Tokyo');
  assert.equal(p.hotel_id, 'high');
  assert.equal(p.book_ref.kind, 'hotel');
  assert.equal(p.total_price!.amount, 16000 * 3);
  assert.equal(p.exhausted, false);
  assert.ok(!JSON.stringify(p).match(/alternativ|count|\bmore\b/i));
  assert.deepEqual(p.seen_hotel_ids, ['high']);
});

test('anime relevance moves the ranking; ties break by id', () => {
  const ca = { c005: ['love-live'] };
  const a = H('a', { clusters: [{ cluster_id: 'c005', role: 'home', distance_km: 1, extra_direct: true }] });
  const b = H('b', { base_score: { total: 60 } });
  const opts = { animeDays: { 'love-live': 2 }, clusterAnime: ca };
  assert.equal(candidatesFor(stay, ['c005'], [b, a], { ...adults, anime_ids: ['love-live'] }, opts)[0].hotel.id, 'a');
  const t1 = H('t1'); const t2 = H('t2');
  assert.deepEqual(candidatesFor(stay, ['c005'], [t2, t1], adults).map((x) => x.hotel.id), ['t1', 't2']);
});

test('planner mode alternatives: every other valid hotel, never the seen one', () => {
  const hs = [H('a', { base_score: { total: 90 } }), H('b', { base_score: { total: 80 } }), H('c', { base_score: { total: 70 } })];
  const c = candidatesFor(stay, ['c005'], hs, adults);
  const alts = alternatives(stay, c, ['a']);
  assert.deepEqual(alts.map((x) => x.hotel_id), ['b', 'c']);
});

test('manual mode cycles through unseen hotels, then shows the first again with exhausted', () => {
  const hs = [H('a', { base_score: { total: 90 } }), H('b', { base_score: { total: 80 } })];
  const c = candidatesFor(stay, ['c005'], hs, adults);
  const first = nextAlternative(stay, c, [], 'Tokyo');
  assert.equal(first.hotel_id, 'a'); assert.equal(first.exhausted, false);
  const second = nextAlternative(stay, c, first.seen_hotel_ids, 'Tokyo');
  assert.equal(second.hotel_id, 'b'); assert.equal(second.exhausted, false);
  const again = nextAlternative(stay, c, second.seen_hotel_ids, 'Tokyo');
  assert.equal(again.hotel_id, 'a'); assert.equal(again.exhausted, true);
  assert.deepEqual(again.seen_hotel_ids, ['a']);
});

test('empty bank falls back to an area search (flagged)', () => {
  const p = proposeHotel(stay, [], 'Tokyo/Bunkyo');
  assert.equal(p.hotel_id, null);
  assert.equal(p.book_ref.kind, 'area_search');
  assert.ok(p.warnings.some((w) => w.code === 'NO_HOME_HOTEL'));
  assert.equal(nextAlternative(stay, [], [], 'Tokyo').book_ref.kind, 'area_search');
});

test('allConfirmed gates the itinerary', () => {
  let p = allocateStays([mkBase('b1', 5, '2027-04-02'), mkBase('b2', 5, '2027-04-07')], ['general']);
  assert.equal(allConfirmed(p), false);
  p = confirmStay(p, 's1', 'a');
  assert.equal(allConfirmed(p), false);
  p = confirmStay(p, 's2', null);
  assert.equal(allConfirmed(p), true);
  assert.equal(allConfirmed({ stays: [], hotel_changes: 0, warnings: [] }), false);
});

test('real data: every stay of a real plan gets a card or an area-search fallback', () => {
  const w = windowOf('2027-04-02T14:10', '2027-04-12T17:40', 10);
  const sk = buildSketches(idx, matrix, adults, w, 's').find((s) => s.sketch_id === 'B')!;
  const skel = buildSkeleton(idx, matrix, adults, w, sk, { seed: 's' });
  const plan = allocateStays(skel.bases, ['capsule-cyberpunk', 'general']);
  for (const s of plan.stays) {
    const base = skel.bases.find((b) => b.base_id === s.base_id)!;
    const cands = candidatesFor(s, base.cluster_ids, hotels, adults);
    const card = proposeHotel(s, cands, base.city_key);
    assert.ok(card.hotel_id === null ? card.book_ref.kind === 'area_search' : hotels.some((h) => h.id === card.hotel_id));
  }
});
