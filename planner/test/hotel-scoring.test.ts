import test from 'node:test';
import assert from 'node:assert/strict';
import { brief } from './helpers.ts';
import {
  scoreHotels, rankStay, rankScored, priceScore, overCapShare, styleScore, animeScore, valueScores, neighbourClusters, clusterAnimeMap,
  candidatesForStay, proposeHotel, nightlyCap, RELATIVE_WEIGHTS, TOTAL_SPLIT, OVER_CAP_MAX,
} from '../src/index.ts';
import type { ScoredHotel, ScoreContext } from '../src/index.ts';

const stay = { stay_id: 's1', base_id: 'b1', category: 'general' as const, nights: 2, check_in: '2027-04-02', check_out: '2027-04-04', status: 'planned' as const, hotel_id: null };
const b0 = { ...brief('01-two-adults-tokyo'), nightly_cap_jpy: 20000, anime_ids: ['ll'] };
const H = (id: string, extra: Partial<ScoredHotel> = {}): ScoredHotel => ({
  id, categories: ['general'], base_score: { total: 50 }, clusters: [{ cluster_id: 'c1', role: 'home', distance_km: 1 }], ...extra,
});
const ctx = (live: Record<string, number> | null, over: Partial<ScoreContext> = {}): ScoreContext => ({
  brief: b0, stay, clusterIds: ['c1'], live, animeDays: { ll: 3 }, clusterAnime: { c1: ['ll'] }, ...over,
});

test('weights: total split and relative parts add up', () => {
  assert.equal(TOTAL_SPLIT.base + TOTAL_SPLIT.relative, 1);
  assert.equal(Object.values(RELATIVE_WEIGHTS).reduce((a, v) => a + v, 0), 100);
});

test('price: full to the cap, linear to 0 at +25%, cheaper gets no extra', () => {
  assert.equal(priceScore(5000, 20000), 100);
  assert.equal(priceScore(20000, 20000), 100);
  assert.equal(priceScore(22500, 20000), 50);
  assert.equal(priceScore(25000, 20000), 0);
  assert.equal(priceScore(null, 20000), null);
  assert.equal(priceScore(99999, null), 100);
  assert.equal(overCapShare(22000, 20000), 0.1);
  assert.equal(nightlyCap(25000, 20000), 'slightly_over');
  assert.equal(nightlyCap(25001, 20000), 'hidden');
});

test('hard filter: a hotel with no live price is never offered', () => {
  const hs = [H('priced'), H('none'), H('zero')];
  const r = scoreHotels(hs, ctx({ priced: 15000, zero: 0 }));
  assert.deepEqual(r.map((x) => x.hotel.id), ['priced']);
});

test('hard filter: more than 25% over the cap is dropped, 25% is kept', () => {
  const r = scoreHotels([H('ok'), H('edge'), H('too')], ctx({ ok: 19000, edge: 25000, too: 25001 }));
  assert.deepEqual(r.map((x) => x.hotel.id).sort(), ['edge', 'ok']);
});

test('hard filters: children, pets, gender policy, closed, hidden, wrong cluster, wrong style', () => {
  const kids = { ...b0, travellers: { men: 1, women: 1, child_ages: [5], pet: false } };
  const live = { a: 10000, b: 10000, c: 10000, d: 10000, e: 10000, f: 10000, g: 10000 };
  const hs = [H('a', { is_capsule: true }), H('b', { closed: true }), H('c', { planner_eligible: false }),
    H('d', { clusters: [{ cluster_id: 'zz', role: 'home', distance_km: 1 }] }), H('e', { categories: ['ryokan'] }), H('f', { allows_children: true }), H('g', { allows_children: false })];
  assert.deepEqual(scoreHotels(hs, ctx(live, { brief: kids })).map((x) => x.hotel.id), ['f']);
  const pet = { ...b0, travellers: { men: 1, women: 1, child_ages: [], pet: true } };
  assert.deepEqual(scoreHotels([H('a'), H('f', { pet_friendly: true })], ctx({ a: 1000, f: 1000 }, { brief: pet })).map((x) => x.hotel.id), ['f']);
});

test('style: confirmed 100, category only 70, other style excluded', () => {
  assert.equal(styleScore(H('a', { styles_confirmed: ['general'] }), 'general'), 100);
  assert.equal(styleScore(H('a'), 'general'), 70);
  assert.equal(styleScore(H('a'), 'ryokan'), null);
});

test('renormalisation: with no quality_class the value part is dropped and the four others sum to 100 (29.5/32.1/25.6/12.8)', () => {
  const [r] = scoreHotels([H('a')], ctx({ a: 15000 }));
  assert.equal(r.weights.value, undefined);
  const w = r.weights;
  assert.ok(Math.abs(w.price! - 29.487) < 0.01 && Math.abs(w.anime! - 32.051) < 0.01 && Math.abs(w.style! - 25.641) < 0.01 && Math.abs(w.needs! - 12.821) < 0.01);
  assert.ok(Math.abs(Object.values(w).reduce((a, v) => a + v!, 0) - 100) < 0.01);
});

test('value is active only when every hotel of the set has quality_class; best value = 100', () => {
  const all = [H('cheap', { quality_class: 'mid' }), H('lux', { quality_class: 'luxury' })];
  const r = scoreHotels(all, ctx({ cheap: 8000, lux: 20000 }));
  assert.equal(r[0].weights.value, 22);
  assert.equal(r.find((x) => x.hotel.id === 'cheap')!.parts.value, 100);
  assert.ok(r.find((x) => x.hotel.id === 'lux')!.parts.value! < 100);
  const mixed = scoreHotels([H('a', { quality_class: 'mid' }), H('b')], ctx({ a: 8000, b: 8000 }));
  assert.ok(mixed.every((x) => x.parts.value == null));
  const v = valueScores([{ id: 'x', quality: 60, price: 10000 }, { id: 'y', quality: 60, price: 20000 }]);
  assert.equal(v.get('x'), 100); assert.equal(v.get('y'), 50);
});

test('total = 40% base + 60% relative', () => {
  const [r] = scoreHotels([H('a', { base_score: { total: 80 } })], ctx({ a: 15000 }));
  assert.ok(Math.abs(r.total - (0.4 * r.base + 0.6 * r.relative)) < 0.002);
  assert.equal(r.base, 80);
});

test('anime relevance: direct = 10, extra 0-9, weighted by days of each anime; unrelated = 0 but kept', () => {
  const ca = { c1: ['ll'], c2: ['kon'] };
  const days = { ll: 3, kon: 1 };
  const direct = H('d', { clusters: [{ cluster_id: 'c1', role: 'home', distance_km: 1, extra_direct: true }] });
  const near = H('n', { clusters: [{ cluster_id: 'c1', role: 'home', distance_km: 1, extra_points: 5 }, { cluster_id: 'c2', role: 'home', distance_km: 1, extra_points: 9 }] });
  const none = H('z');
  assert.equal(animeScore(direct, days, ca), 75);            // 3 of 4 days at 10/10
  assert.equal(animeScore(near, days, ca), (100 * (0.5 * 3 + 0.9 * 1)) / 4);
  assert.equal(animeScore(none, days, ca), 0);
  assert.equal(animeScore(none, {}, ca), null);
  const r = scoreHotels([direct, none], ctx({ d: 10000, z: 10000 }, { animeDays: days, clusterAnime: ca }));
  assert.equal(r.length, 2);
  assert.ok(rankScored(r)[0].hotel.id === 'd');
});

test('ranking: under-cap hotels come before over-cap ones even if the over-cap one scores higher', () => {
  const great = H('great', { base_score: { total: 100 }, clusters: [{ cluster_id: 'c1', role: 'home', distance_km: 1, extra_direct: true }] });
  const plain = H('plain', { base_score: { total: 10 } });
  const r = rankScored(scoreHotels([great, plain], ctx({ great: 24000, plain: 15000 })));
  assert.deepEqual(r.map((x) => x.hotel.id), ['plain', 'great']);
});

test('fallback 1: nothing under the cap but one within 25% -> over_cap step with a warning', () => {
  const r = rankStay([H('a')], ctx({ a: 23000 }));
  assert.equal(r.step, 'over_cap');
  assert.equal(r.ranked.length, 1);
  assert.ok(r.warnings.some((w) => w.code === 'NO_HOTEL_UNDER_CAP' && w.params?.step === 'over_cap'));
  assert.equal(r.ranked[0].warnings.find((w) => w.code === 'SLIGHTLY_OVER_BUDGET')!.severity, 'info'); // 15% over
  const strong = rankStay([H('a')], ctx({ a: 24500 }));
  assert.equal(strong.ranked[0].warnings.find((w) => w.code === 'SLIGHTLY_OVER_BUDGET')!.severity, 'warn');
  const mild = rankStay([H('a')], ctx({ a: 21000 }));
  assert.equal(mild.ranked[0].warnings.find((w) => w.code === 'SLIGHTLY_OVER_BUDGET')!.severity, 'info');
});

test('fallback 2: base cluster empty -> hotels of a neighbouring cluster, flagged', () => {
  const far = H('far', { clusters: [{ cluster_id: 'c2', role: 'home', distance_km: 3 }] });
  const r = rankStay([far], ctx({ far: 15000 }), ['c2']);
  assert.equal(r.step, 'neighbour_cluster');
  assert.deepEqual(r.ranked.map((x) => x.hotel.id), ['far']);
  assert.ok(r.warnings.some((w) => w.code === 'NEIGHBOUR_CLUSTER_HOTEL'));
  assert.deepEqual(r.cluster_ids, ['c2']);
});

test('fallback 3: nothing anywhere -> move-one-night suggestion and an area-search card, never a made-up hotel', () => {
  const sc = candidatesForStay(stay, ['c1'], [H('a'), H('b')], b0, { live: {}, neighbourIds: ['c2'] });
  assert.equal(sc.step, 'move_night');
  assert.equal(sc.candidates.length, 0);
  assert.ok(sc.warnings.some((w) => w.code === 'MOVE_ONE_NIGHT_SUGGESTED'));
  const p = proposeHotel(stay, sc.candidates, 'Tokyo', sc.warnings);
  assert.equal(p.hotel_id, null);
  assert.equal(p.book_ref.kind, 'area_search');
  assert.ok(p.warnings.some((w) => w.code === 'MOVE_ONE_NIGHT_SUGGESTED'));
});

test('a live price becomes the card price (live, not approximate)', () => {
  const sc = candidatesForStay(stay, ['c1'], [H('a')], b0, { live: { a: 18000 } });
  const p = proposeHotel(stay, sc.candidates, 'Tokyo', sc.warnings);
  assert.equal(p.price_kind, 'live');
  assert.equal(p.nightly_price!.amount, 18000);
  assert.equal(p.nightly_price!.approx, false);
  assert.equal(p.total_price!.amount, 36000);
});

test('multi-anime weighting: more days for an anime shifts the winner', () => {
  const ca = { c1: ['ll'], c2: ['kon'] };
  const llHotel = H('ll-h', { clusters: [{ cluster_id: 'c1', role: 'home', distance_km: 1, extra_direct: true }, { cluster_id: 'c2', role: 'home', distance_km: 1 }] });
  const konHotel = H('kon-h', { clusters: [{ cluster_id: 'c1', role: 'home', distance_km: 1 }, { cluster_id: 'c2', role: 'home', distance_km: 1, extra_direct: true }] });
  const live = { 'll-h': 10000, 'kon-h': 10000 };
  assert.equal(rankScored(scoreHotels([llHotel, konHotel], ctx(live, { animeDays: { ll: 5, kon: 1 }, clusterAnime: ca })))[0].hotel.id, 'll-h');
  assert.equal(rankScored(scoreHotels([llHotel, konHotel], ctx(live, { animeDays: { ll: 1, kon: 5 }, clusterAnime: ca })))[0].hotel.id, 'kon-h');
});

test('helpers: neighbour clusters by distance, cluster -> anime map', () => {
  const cl = (id: string, lat: number) => ({ id, centre: { lat, lng: 139 } }) as any;
  assert.deepEqual(neighbourClusters([cl('a', 35), cl('b', 35.1), cl('c', 40)], ['a']), ['b']);
  assert.deepEqual(clusterAnimeMap([{ cluster_ids: ['c1'], anime_ids: ['x', 'y'] }, { cluster_ids: ['c1', 'c2'], anime_ids: ['x'] }]), { c1: ['x', 'y'], c2: ['x'] });
});

test('real bank: every eligible hotel scores finitely and no hotel gets NaN', async () => {
  const { idx } = await import('./helpers.ts');
  const hs = (idx.hotels as any[]).filter((h) => h.planner_eligible !== false) as ScoredHotel[];
  const live = Object.fromEntries(hs.map((h) => [h.id, 15000]));
  const cl = (idx as any).clusters[0].id as string;
  const r = scoreHotels(hs, { ...ctx(live), brief: b0, clusterIds: [cl], animeDays: {}, clusterAnime: clusterAnimeMap((idx as any).locations) });
  assert.ok(r.every((x) => Number.isFinite(x.total) && x.total >= 0 && x.total <= 100));
});
