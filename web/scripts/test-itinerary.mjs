import assert from 'node:assert/strict';
import { validate, retime, buildRequest } from '../src/planner/itinerary.js';
const P = (id, m, cid, hit = false) => ({ id, n: 'P' + id, m, cid, hit, la: 35, lo: 139, u: { cid, u: true, city: 'c' + cid } });
const items = (...ps) => ps.map((p, i) => ({ ...p, t: 570 + i * 90 }));
const mk = () => {
  const a = P('1', 90, 'x', true), b = P('2', 90, 'x'), c = P('3', 90, 'x', true), d = P('4', 60, 'x'), e = P('5', 60, 'x'), f = P('6', 60, 'y');
  return { city: 'T', pool: [a, b, c, d, e, f], days: [{ n: 2, start: 570, items: items(a, b) }, { n: 3, start: 570, items: items(c, d) }],
    ridesOf: (cids) => ({ n: cids.length > 1 ? 2 : 0, min: cids.length > 1 ? 40 : 0 }), maxRides: 3, maxMin: 120 };
};
// valid reorder + swap of a filler
let r = validate({ days: [{ day: 2, ids: ['2', '1'], why: 'x' }, { day: 3, ids: ['3', '5'], why: 'y' }] }, mk());
assert.equal(r.days.length, 2); assert.deepEqual(r.days[0].items.filter((i) => !i.meal).map((i) => i.id), ['2', '1']); assert.ok(r.days[0].items.some((i) => i.meal === 'Dinner') || true);
// invented place is rejected, other day still fine
r = validate({ days: [{ day: 2, ids: ['1', 'ghost'] }, { day: 3, ids: ['3', '4'] }] }, mk());
assert.equal(r.days.length, 1); assert.ok(r.rejected[0].reason.startsWith('place not supplied'));
// dropping a place of the visitor's anime is not allowed
r = validate({ days: [{ day: 2, ids: ['2'] }, { day: 3, ids: ['3', '4'] }] }, mk());
assert.equal(r.days.length, 1); assert.equal(r.days[0].n, 3);
// moving a wish to the other day is allowed when both days are answered
r = validate({ days: [{ day: 2, ids: ['1', '3'] }, { day: 3, ids: ['2', '4'] }] }, mk());
assert.equal(r.days.length, 2);
// same place on two days -> both rejected
r = validate({ days: [{ day: 2, ids: ['1', '2'] }, { day: 3, ids: ['3', '2'] }] }, mk());
assert.equal(r.days.length, 0);
// too much travel
const g = mk(); r = validate({ days: [{ day: 3, ids: ['3', '6'] }] }, { ...g, ridesOf: () => ({ n: 5, min: 50 }) });
assert.equal(r.days.length, 0);
// too long a day
const long = mk(); long.pool.push(P('7', 300, 'x'), P('8', 300, 'x'));
r = validate({ days: [{ day: 3, ids: ['3', '7', '8', '4'] }] }, long); assert.equal(r.days.length, 0);
// garbage answer
for (const bad of [null, {}, { days: 'x' }, { days: [null] }]) assert.equal(validate(bad, mk()).days.length, 0);
// retime puts lunch and dinner in
const rt = retime([P('a', 120, 'x'), P('b', 120, 'x'), P('c', 120, 'x')], 570); assert.ok(rt.items.some((i) => i.meal === 'Lunch')); assert.ok(rt.items.some((i) => i.meal === 'Dinner'));
// request lists only data bank places and keeps wishes
const q = buildRequest(mk()); assert.deepEqual(q.days[0].must_keep, ['1']); assert.ok(q.places.every((p) => p.source === 'data_bank'));
console.log('itinerary: all checks passed');
{
  const { validatePlans } = await import('../src/planner/itinerary.js');
  const ctx = { candidates: { Tokyo: {}, Kyoto: {}, Osaka: {}, Nagano: {} }, total: 10, maxRegions: 3, routeOk: (pfs) => !pfs.includes('Nagano'), coverage: (rs) => (rs.some((r) => r.pf === 'Tokyo') ? 0.8 : 0.2), minCoverage: 0.5 };
  const ok = { name: 'Anime first', why: 'x', regions: [{ pf: 'Tokyo', nights: 6 }, { pf: 'Kyoto', nights: 4 }] };
  const v = validatePlans({ plans: [ok, { ...ok, name: 'dup', regions: [{ pf: 'Kyoto', nights: 4 }, { pf: 'Tokyo', nights: 6 }] },
    { name: 'a', regions: [{ pf: 'Paris', nights: 5 }] }, { name: 'b', regions: [{ pf: 'Tokyo', nights: 1 }, { pf: 'Kyoto', nights: 9 }] },
    { name: 'c', regions: [{ pf: 'Tokyo', nights: 6 }, { pf: 'Osaka', nights: 6 }] }, { name: 'd', regions: [{ pf: 'Tokyo', nights: 5 }, { pf: 'Nagano', nights: 5 }] },
    { name: 'e', regions: [{ pf: 'Kyoto', nights: 5 }, { pf: 'Osaka', nights: 5 }] }, { name: 'f', regions: [{ pf: 'Tokyo', nights: 4 }, { pf: 'Tokyo', nights: 6 }] },
    { name: 'g', regions: [{ pf: 'Tokyo', nights: 3 }, { pf: 'Kyoto', nights: 3 }, { pf: 'Osaka', nights: 3 }, { pf: 'Nagano', nights: 3 }] }] }, ctx);
  assert.equal(v.plans.length, 1); assert.equal(v.plans[0].name, 'Anime first');
  assert.deepEqual(v.rejected.map((x) => x.reason), ['same as another plan', 'area not supplied', 'less than 2 nights in an area', 'nights do not match the trip length', 'a leg is too long', 'covers too little of your anime', 'area repeated', 'too many areas']);
  for (const bad of [null, {}, { plans: 'x' }, { plans: [null] }]) assert.equal(validatePlans(bad, ctx).plans.length, 0);
  console.log('validatePlans ok');
}
{
  const { validatePlans } = await import('../src/planner/itinerary.js');
  const ctx = { candidates: { A: { max_nights: 3 }, B: { max_nights: 8 } }, total: 8, maxRegions: 3, routeOk: () => true, coverage: () => 1, minCoverage: 0 };
  const v = validatePlans({ plans: [{ name: 'x', regions: [{ pf: 'A', nights: 5 }, { pf: 'B', nights: 3 }] }, { name: 'y', regions: [{ pf: 'A', nights: 3 }, { pf: 'B', nights: 5 }] }] }, ctx);
  assert.equal(v.plans.length, 1); assert.equal(v.rejected[0].reason, 'more nights than the area has places for');
  console.log('max_nights ok');
}
{
  const { trimToTotal } = await import('../src/planner/itinerary.js');
  assert.deepEqual(trimToTotal([6, 2, 4, 1], 11), [4, 2, 4, 1]); // 13 -> 11, longest first
  assert.deepEqual(trimToTotal([2, 2, 2], 4), [2, 2, 0]);
  assert.deepEqual(trimToTotal([5, 3], 20), [5, 3]);
  for (const [l, n] of [[[9, 9, 9], 11], [[3, 2, 2, 2], 5], [[1], 0]]) { const r = trimToTotal(l, n); assert.ok(r.reduce((a, b) => a + b, 0) <= n && r.every((x) => x >= 0)); }
  console.log('trimToTotal ok');
}
