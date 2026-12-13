import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { budgetScope, nightlyCap, newLedger, refill, charge, chargeAll, addPack, estimate, planEstimate, needsConfirmation, InsufficientCredits } from '../src/index.ts';

const fxp = (p: string) => JSON.parse(readFileSync(new URL(`../../packages/contract/fixtures/${p}`, import.meta.url), 'utf8'));
const base = { total_jpy: 450000, nights: 6, flights_jpy: 405000, local_transport_jpy: 40000, food_jpy: 90000, nightly_cap_jpy: 30000 };

test('budget fixture reproduced exactly', () => {
  const r = budgetScope(fxp('budget-inputs/01-stay-flights-scope.json'));
  const exp = fxp('budget/01-stay-flights-scope.json');
  assert.equal(r.remainder_jpy, exp.remainder_jpy);
  assert.equal(r.per_night_jpy, exp.per_night_jpy);
  assert.equal(r.cap_exceeds_remainder, exp.cap_exceeds_remainder);
  assert.deepEqual(r.lines.map((l) => [l.key, l.kind, l.amount_jpy]), exp.lines.map((l: any) => [l.key, l.kind, l.amount_jpy]));
});

test('all four scopes deduct only what is in scope, and the lines add up', () => {
  const want = { stay: 450000, stay_flights: 45000, stay_flights_transport: 5000, everything: 0 } as const;
  for (const scope of Object.keys(want) as (keyof typeof want)[]) {
    const r = budgetScope({ ...base, scope });
    assert.equal(r.remainder_jpy, want[scope], scope);
    const sum = r.lines.filter((l) => l.kind === 'budget' || l.kind === 'deduction').reduce((s, l) => s + l.amount_jpy, 0);
    assert.equal(Math.max(0, sum), r.remainder_jpy, scope);
    assert.equal(r.per_night_jpy, Math.floor(r.remainder_jpy / 6));
  }
});

test('remainder never goes negative and per-night survives one night', () => {
  const r = budgetScope({ ...base, scope: 'everything', total_jpy: 100000, nights: 1 });
  assert.equal(r.remainder_jpy, 0);
  assert.equal(r.per_night_jpy, 0);
});

test('nightly cap: ok, slightly over up to +20%, hidden above', () => {
  assert.equal(nightlyCap(22000, 22000), 'ok');
  assert.equal(nightlyCap(26400, 22000), 'slightly_over');
  assert.equal(nightlyCap(26401, 22000), 'hidden');
  assert.equal(nightlyCap(99999, null), 'ok');
  assert.equal(nightlyCap(null, 22000), 'ok');
});

const T0 = '2026-12-13T08:00:00Z';
test('new ledger starts at the daily cap of 150', () => {
  const l = newLedger('a', 'member', '2026-12-13', T0);
  assert.equal(l.balance_daily, 150);
  assert.equal(l.balance_packs, 0);
});

test('refill tops up to the cap, never above, and only once per date', () => {
  let l = newLedger('a', 'member', '2026-12-13', T0);
  l = charge(l, 'itinerary_day', 11, T0); // -66
  assert.equal(l.balance_daily, 84);
  assert.equal(refill(l, '2026-12-13', T0), l);
  l = refill(l, '2026-12-14', T0);
  assert.equal(l.balance_daily, 150);
  l = refill(l, '2026-12-15', T0);
  assert.equal(l.balance_daily, 150);
  assert.equal(l.entries.at(-1)!.amount, 0);
});

test('no accumulation over 7 simulated days (property)', () => {
  let l = newLedger('a', 'member', '2026-12-01', T0);
  for (let d = 2; d <= 8; d++) {
    if (d % 2 === 0) l = charge(l, 'chat_turn', 10, T0);
    l = refill(l, `2026-12-${String(d).padStart(2, '0')}`, T0);
    assert.ok(l.balance_daily <= 150);
    assert.equal(l.balance_daily, 150);
  }
});

test('packs never change with refill or time and are spent after daily', () => {
  let l = addPack(newLedger('a', 'member', '2026-12-01', T0), 300, T0);
  l = refill(l, '2027-12-01', T0);
  assert.equal(l.balance_packs, 300);
  l = charge(l, 'itinerary_day', 30, T0); // 180: 150 daily + 30 packs
  assert.equal(l.balance_daily, 0);
  assert.equal(l.balance_packs, 270);
  const e = l.entries.at(-1)!;
  assert.deepEqual([e.from_daily, e.from_packs], [150, 30]);
});

test('insufficient credits throws and changes nothing', () => {
  const l = newLedger('a', 'guest', '2026-12-13', T0);
  assert.throws(() => charge(l, 'itinerary_day', 26, T0), InsufficientCredits);
  assert.equal(l.balance_daily, 150);
  assert.throws(() => chargeAll(l, [{ op: 'itinerary_day', units: 20 }, { op: 'itinerary_day', units: 10 }], T0), InsufficientCredits);
  assert.equal(l.balance_daily, 150);
});

test('two charges in a row never overspend (sequential atomicity)', () => {
  let l = newLedger('a', 'member', '2026-12-13', T0);
  let ok = 0;
  for (let i = 0; i < 5; i++) { try { l = charge(l, 'itinerary_day', 10, T0); ok++; } catch (e) { assert.ok(e instanceof InsufficientCredits); } }
  assert.equal(ok, 2);
  assert.equal(l.balance_daily, 30);
});

test('estimate matches the fixture and flags heavy operations', () => {
  const l = newLedger('a', 'member', '2026-12-13', T0);
  const e = planEstimate(l, 11, 2);
  const f = fxp('credit-estimates/01-new-plan.json');
  assert.equal(e.credits, f.credits);
  assert.equal(e.affordable, true);
  assert.equal(e.from_daily, 80);
  assert.equal(needsConfirmation(e), true); // 80 > 20
  assert.equal(needsConfirmation(estimate(l, [{ op: 'chat_turn', units: 1 }])), false);
  assert.equal(needsConfirmation(estimate(l, [{ op: 'hotel_change_relayout', units: 1 }])), true);
  assert.equal(estimate(l, [{ op: 'itinerary_day', units: 100 }]).affordable, false);
});
