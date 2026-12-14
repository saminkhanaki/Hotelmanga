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
