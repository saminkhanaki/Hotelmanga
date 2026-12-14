import assert from 'node:assert/strict';
import { chooseStays } from '../src/planner/stays.js';
const P = { a: 452, b: 200, c: 100, d: 130, e: 144, f: 145 }, SOLD = new Set(['x']);
const hs = (...ids) => ids.map((id) => [id, [], 'mid', 8, 1, id]);
const price = (h) => (h[0] in P ? P[h[0]] : null), sold = (h) => SOLD.has(h[0]);
// the reported case: cap 120, first listed $200, a $452 stay, one sold out
let r = chooseStays(hs('b', 'x', 'a'), { price, sold, cap: 120 });
assert.equal(r.kind, 'none'); assert.deepEqual(r.list.map((h) => h[0]), ['b', 'a']); assert.equal(r.pick[0], 'b'); assert.equal(r.over.get(r.list[0]), 80);
assert.ok(!r.list.some((h) => h[0] === 'x'), 'sold out never shown');
// within the cap wins over a better-ranked stay above it
r = chooseStays(hs('a', 'b', 'c'), { price, sold, cap: 120 }); assert.equal(r.kind, 'fit'); assert.equal(r.pick[0], 'c'); assert.ok(!r.list.some((h) => h[0] === 'a' || h[0] === 'b'));
// 20% tolerance: 144 ok, 145 not
r = chooseStays(hs('d', 'e', 'f'), { price, sold, cap: 120 }); assert.deepEqual(r.list.map((h) => h[0]), ['d', 'e']); assert.equal(r.kind, 'tolerance'); assert.equal(r.over.get(r.list[1]), 24);
r = chooseStays(hs('c', 'e', 'f'), { price, sold, cap: 120 }); assert.deepEqual(r.list.map((h) => h[0]), ['c', 'e']); assert.equal(r.pick[0], 'c');
// an unconfirmed stay is never the default pick when a confirmed one exists
r = chooseStays(hs('u1', 'c'), { price, sold, cap: 120 }); assert.equal(r.pick[0], 'c'); assert.equal(r.list[0][0], 'c');
// no live prices at all: nothing is auto-confirmed
r = chooseStays(hs('u1', 'u2'), { price, sold, cap: 120 }); assert.equal(r.kind, 'unpriced'); assert.equal(r.pick, null); assert.equal(r.list.length, 2);
// no cap: confirmed first
r = chooseStays(hs('u1', 'b'), { price, sold, cap: null }); assert.equal(r.pick[0], 'b');
// nothing at all
r = chooseStays(hs('x'), { price, sold, cap: 120 }); assert.equal(r.list.length, 0); assert.equal(r.hidden, 1);
console.log('stays: all checks passed');
