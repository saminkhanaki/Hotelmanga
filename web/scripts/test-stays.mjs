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
{
  const { nextPage } = await import('../src/planner/stays.js');
  const mk = (id, ...c) => [id, c, 'mid', 8, 1, id];
  const cats = (h) => h[1], used = new Set();
  const all = [mk('c1', 'capsule-cyberpunk'), mk('c2', 'capsule-cyberpunk'), mk('c3', 'capsule-cyberpunk'), mk('c4', 'capsule-cyberpunk', 'manga-sleepover'), mk('g1', 'general'), mk('r1', 'ryokan'), mk('c5', 'capsule-cyberpunk'), mk('g2', 'general')];
  const match = (h) => h[1].includes('capsule-cyberpunk');
  // the reported case: all top-ranked stays are capsule hotels, the visitor did not ask for capsule only
  let p1 = nextPage(all, used, { cats, match, onlyCapsule: false }).map((h) => h[0]);
  assert.equal(p1.length, 3); assert.ok(p1.includes('g1') || p1.includes('r1'), 'one regular option'); assert.ok(p1.filter((x) => x.startsWith('c')).length <= 2);
  p1.forEach((id) => used.add(all.find((h) => h[0] === id)));
  const p2 = nextPage(all, used, { cats, match, onlyCapsule: false }).map((h) => h[0]);
  assert.ok(p2.every((id) => !p1.includes(id)), 'no repeats on the next page'); assert.equal(p2.length, 3);
  p2.forEach((id) => used.add(all.find((h) => h[0] === id)));
  const p3 = nextPage(all, used, { cats, match, onlyCapsule: false }).map((h) => h[0]);
  assert.equal(p1.length + p2.length + p3.length, 8); assert.equal(new Set([...p1, ...p2, ...p3]).size, 8);
  p3.forEach((id) => used.add(all.find((h) => h[0] === id)));
  assert.equal(nextPage(all, used, { cats, match }).length, 0, 'nothing left');
  // capsule only: no contrast forced
  const only = nextPage(all, new Set(), { cats, match, onlyCapsule: true }).map((h) => h[0]); assert.deepEqual(only, ['c1', 'c2', 'c3']);
  // fewer than a page left
  assert.equal(nextPage(all.slice(0, 2), new Set(), { cats, match }).length, 2);
  console.log('nextPage ok');
}
