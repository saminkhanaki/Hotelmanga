import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brief } from './helpers.ts';
import { searchWindow, acceptable, rank, shortlist, lockTrip, proposeNext, shortStayAllowed, wantedNights } from '../src/index.ts';
import type { FlightOffer } from '../src/index.ts';

const fx = JSON.parse(readFileSync(new URL('../../packages/contract/fixtures/flights/result-with-times.json', import.meta.url), 'utf8')).offers as FlightOffer[];
const mk = (id: string, price: number, mins: number, nights = 10): FlightOffer => ({ ...fx[0], offer_id: id, price: { ...fx[0].price, amount: price }, total_minutes: mins, nights });

test('default stay is 10 nights and every query keeps it', () => {
  const b = { ...brief('01-two-adults-tokyo'), dates: { start_date: '2027-04-02', end_date: null, month: null, nights: null } };
  assert.equal(wantedNights(b), 10);
  assert.equal(shortStayAllowed(b), false);
  const q = searchWindow(b);
  assert.ok(q.length > 0);
  for (const x of q) assert.ok((Date.parse(x.ret_date) - Date.parse(x.out_date)) / 86400000 >= 10);
  assert.equal(q[0].shift_days, 0);
  assert.deepEqual([...new Set(q.map((x) => x.airport))].sort(), ['HND', 'NRT']);
  assert.ok(Math.max(...q.map((x) => x.shift_days)) === 3);
});

test('a fixed pair of dates may be short and the return does not move', () => {
  const b = { ...brief('01-two-adults-tokyo'), dates: { start_date: '2027-05-10', end_date: '2027-05-14', month: null, nights: null } };
  assert.equal(shortStayAllowed(b), true);
  const q = searchWindow(b);
  assert.ok(q.every((x) => x.ret_date === '2027-05-14'));
});

test('month-only brief has no queries until a date exists', () => {
  const b = { ...brief('01-two-adults-tokyo'), dates: { start_date: null, end_date: null, month: '2027-04', nights: null } };
  assert.deepEqual(searchWindow(b), []);
});

test('acceptable drops stays under 10 nights unless allowed', () => {
  const b = { ...brief('01-two-adults-tokyo'), dates: { start_date: '2027-04-02', end_date: null, month: null, nights: null } };
  assert.deepEqual(acceptable([mk('a', 1, 1, 7), mk('b', 1, 1, 10)], b).map((o) => o.offer_id), ['b']);
  const short = { ...b, dates: { ...b.dates, nights: 5 } };
  assert.equal(acceptable([mk('a', 1, 1, 5)], short).length, 1);
});

test('ranking is deterministic and breaks ties by the other criterion then id', () => {
  const offers = [mk('c', 100, 900), mk('a', 100, 800), mk('b', 90, 1000), mk('d', 120, 700)];
  const r1 = rank(offers);
  const r2 = rank([...offers].reverse());
  assert.deepEqual(r1.cheapest.map((o) => o.offer_id), r2.cheapest.map((o) => o.offer_id));
  assert.deepEqual(r1.cheapest.map((o) => o.offer_id), ['b', 'a', 'c', 'd']);
  assert.equal(r1.fastest[0].offer_id, 'd');
  assert.deepEqual(r1.balanced.map((o) => o.offer_id), r2.balanced.map((o) => o.offer_id));
});

test('shortlist gives at most 3 distinct offers, tagged', () => {
  const s = shortlist([mk('a', 100, 800), mk('b', 90, 1000), mk('d', 120, 700), mk('e', 130, 1200)]);
  assert.ok(s.length <= 3);
  assert.equal(new Set(s.map((o) => o.offer_id)).size, s.length);
  assert.equal(shortlist([]).length, 0);
  assert.equal(shortlist([mk('only', 1, 1)]).length, 1);
});

test('lockTrip from an offer matches the fixture window', () => {
  const w = lockTrip(fx[0]);
  assert.equal(w.nights, 10);
  assert.equal(w.day1_mode, 'evening_only'); // lands 18:05
  assert.equal(w.assumed_time, false);
  assert.equal(w.arrival_airport, 'HND');
});

test('missing times become noon and are flagged', () => {
  const w = lockTrip({ arrive_at: '2027-05-10', depart_at: '2027-05-20' });
  assert.equal(w.arrive_at, '2027-05-10T12:00');
  assert.equal(w.depart_at, '2027-05-20T12:00');
  assert.equal(w.assumed_time, true);
  assert.equal(w.nights, 10);
  assert.equal(w.short_stay, false);
});

test('late arrival is evening_only; early departure is transfer_morning', () => {
  const w = lockTrip({ arrive_at: '2027-05-10T16:00', depart_at: '2027-05-13T09:30' });
  assert.equal(w.day1_mode, 'evening_only');
  assert.equal(w.last_day_mode, 'transfer_morning');
  assert.equal(w.short_stay, true);
  assert.equal(lockTrip({ arrive_at: '2027-05-10T06:00', depart_at: '2027-05-20T23:30' }).day1_mode, 'normal');
  assert.equal(lockTrip({ arrive_at: '2027-05-10T06:00', depart_at: '2027-05-20T23:30' }).last_day_mode, 'early_end');
});

test('proposeNext: next ranked offer, then widen dates 1-3, then airports, then exhausted', () => {
  const offers = [mk('a', 100, 800), mk('b', 90, 1000)];
  const st = { ranking: 'cheapest' as const, rejected_offer_ids: [] as string[], shift_days_tried: 0, airports_tried: ['HND'] };
  const n1 = proposeNext(st, offers);
  assert.equal(n1.kind === 'offer' && n1.offer.offer_id, 'b');
  const all = { ...st, rejected_offer_ids: ['a', 'b'] };
  assert.deepEqual(proposeNext(all, offers), { kind: 'widen', shift_days: 1, airport: null });
  assert.deepEqual(proposeNext({ ...all, shift_days_tried: 3 }, offers), { kind: 'widen', shift_days: 3, airport: 'NRT' });
  assert.deepEqual(proposeNext({ ...all, shift_days_tried: 3, airports_tried: ['HND', 'NRT'] }, offers), { kind: 'exhausted' });
  assert.deepEqual(proposeNext(all, []), { kind: 'widen', shift_days: 1, airport: null });
});
