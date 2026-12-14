import assert from 'node:assert/strict';
import { readRevision, readLocal, whatNext, moneyFrom, startsToCatch } from '../src/planner/revise.js';
const ctx = { today: new Date('2026-12-14T00:00:00Z'), iataOf: (s) => ({ london: 'LON', lon: 'LON', istanbul: 'IST' })[String(s).toLowerCase()] || null };
// the reported case: "I prefer Feb 5 departure from london" at the flight step
let r = readRevision({ origin_city: 'London', origin_iata: 'LON', earliest_start: '2027-02-05', latest_start: '2027-02-05', min_days: null }, ctx);
assert.equal(r.changes.origin, 'London'); assert.equal(r.changes.dates.from.toISOString().slice(0, 10), '2027-02-05'); assert.equal(r.changes.dates.min, null);
assert.equal(whatNext(r.changes, 3), 'events'); assert.equal(whatNext(r.changes, 1), 'noted');
// incomplete: the model asks, nothing changes
r = readRevision({ clarify: 'Which month do you mean?' }, ctx); assert.equal(r.clarify, 'Which month do you mean?'); assert.equal(whatNext(r.changes, 3), 'none');
// past date and unknown city are refused with a question, never applied
r = readRevision({ earliest_start: '2026-01-05' }, ctx); assert.ok(r.clarify && !r.changes.dates);
r = readRevision({ origin_city: 'Atlantis' }, ctx); assert.ok(r.clarify && !r.changes.origin);
// preferences after the routes were shown rebuild the routes; origin alone goes back to flights
r = readRevision({ max_price_per_night: 90, price_currency: 'USD', culture_mix: 'equal_mix' }, ctx); assert.equal(r.changes.price.n, 90); assert.equal(whatNext(r.changes, 8), 'sketches'); assert.equal(whatNext(r.changes, 5), 'noted');
r = readRevision({ origin_city: 'Istanbul' }, ctx); assert.equal(whatNext(r.changes, 9), 'flights');
// garbage values are dropped
r = readRevision({ min_days: 99, men: -3, cabin: ['Space'], stay_styles: ['x'] }, ctx); assert.deepEqual(r.changes, {});
// the full sentence from the anime step: "2 weeks in april, demon slayer, for a couple, from Chicago, economy, mid hotels under 110"
r = readRevision({ earliest_start: '2027-04-01', latest_start: '2027-04-30', min_days: 14, max_days: 14, adults: 2, origin_city: 'Chicago', origin_iata: 'CHI', cabin: ['Economy'], hotel_tier: 'mid', max_price_per_night: 110, price_currency: 'USD', anime_titles: ['Demon Slayer'] }, { ...ctx, iataOf: (s) => ({ chi: 'CHI' })[String(s).toLowerCase()] || ctx.iataOf(s) });
assert.equal(r.changes.origin, 'CHI'); assert.equal(r.changes.dates.min, 14); assert.equal(r.changes.dates.to.toISOString().slice(0, 10), '2027-04-30');
assert.equal(r.changes.travellers.adults, 2); assert.equal(r.changes.travellers.men, null); assert.equal(r.changes.travellers.women, null); assert.deepEqual(r.changes.cabin, ['Economy']); assert.equal(r.changes.price.n, 110); assert.deepEqual(r.changes.anime, ['Demon Slayer']);
// a greeting changes nothing and gets a question
r = readRevision({ clarify: 'Hi! Which trip would you like to plan?', anime_titles: [] }, ctx); assert.deepEqual(r.changes, {}); assert.match(r.clarify, /Which trip/);
// currency: any currency is read and converted, never assumed to be dollars
const iso = (d) => d.toISOString().slice(0, 10);
r = readRevision({ max_price_per_night: 120, price_currency: 'GBP' }, ctx); assert.equal(r.changes.price.n, 152); assert.deepEqual(r.changes.price.orig, { n: 120, cur: 'GBP' });
r = readRevision({ max_price_per_night: 20000, price_currency: 'JPY' }, ctx); assert.equal(r.changes.price.n, 134);
r = readRevision({ max_price_per_night: 100, price_currency: 'eur' }, ctx); assert.equal(r.changes.price.n, 108);
r = readRevision({ max_price_per_night: 110, price_currency: 'USD' }, ctx); assert.equal(r.changes.price.n, 110); assert.equal(r.changes.price.orig, null);
r = readRevision({ max_price_per_night: 120, price_currency: null }, ctx); assert.ok(!r.changes.price); assert.equal(r.askPrice, 120); assert.match(r.clarify, /Which currency/);
r = readRevision({ max_price_per_night: 120, price_currency: null, clarify: 'Quelle devise pour 120 ?' }, ctx); assert.equal(r.clarify, 'Quelle devise pour 120 ?');
r = readRevision({ max_price_per_night: 5, price_currency: 'XYZ' }, ctx); assert.ok(!r.changes.price && r.clarify);
assert.deepEqual(moneyFrom('under £120 a night'), { n: 120, cur: 'GBP' }); assert.deepEqual(moneyFrom('15,000 yen'), { n: 15000, cur: 'JPY' }); assert.deepEqual(moneyFrom('120'), { n: 120, cur: null }); assert.deepEqual(moneyFrom('$90'), { n: 90, cur: 'USD' });
// a month with an event inside it: start dates that catch Love Live 20-22 Mar in a 14-day trip, window 1-31 Mar
const ev = { st: new Date('2027-03-20T00:00:00Z'), en: new Date('2027-03-22T00:00:00Z') };
let st = startsToCatch(ev, { s0: new Date('2027-03-01T00:00:00Z'), W: 30, L: 14 });
assert.equal(st.length, 3); assert.ok(st.every((d) => iso(d) <= '2027-03-20' && iso(new Date(d.getTime() + 13 * 864e5)) >= '2027-03-22'), st.map(iso).join());
assert.equal(iso(st[0]), '2027-03-09'); assert.equal(iso(st[2]), '2027-03-20');
// event outside the window: nothing to offer; trip shorter than the event: partial overlap offered
assert.deepEqual(startsToCatch({ st: new Date('2027-05-20T00:00:00Z'), en: new Date('2027-05-22T00:00:00Z') }, { s0: new Date('2027-03-01T00:00:00Z'), W: 30, L: 14 }), []);
assert.ok(startsToCatch({ st: new Date('2027-03-20T00:00:00Z'), en: new Date('2027-03-28T00:00:00Z') }, { s0: new Date('2027-03-01T00:00:00Z'), W: 30, L: 3 }).length >= 1);
// NEVER GUESS: every filled field needs a quote that is really in the typed text
const T = 'alone, just me';
r = readRevision({ origin_city: 'Sydney', origin_iata: 'SYD', adults: 1, men: 1, evidence: { origin: null, travellers: 'alone, just me' } }, { ...ctx, text: T, iataOf: (x) => ({ sydney: 'SYD', syd: 'SYD' })[String(x).toLowerCase()] || null });
assert.ok(!r.changes.origin, 'origin was never said'); assert.deepEqual(r.dropped.includes('origin'), true);
r = readRevision({ adults: 1, evidence: { travellers: 'alone, just me' } }, { ...ctx, text: T });
assert.equal(r.changes.travellers.adults, 1); assert.equal(r.changes.travellers.men, null); assert.equal(r.changes.travellers.women, null);
// a quote that is not in the text drops the field, a missing quote too, in any language
r = readRevision({ earliest_start: '2027-03-01', latest_start: '2027-03-31', evidence: { dates: 'in March' } }, { ...ctx, text: 'I like ryokan' }); assert.ok(!r.changes.dates);
r = readRevision({ cabin: ['Economy'], evidence: {} }, { ...ctx, text: 'economy please' }); assert.ok(!r.changes.cabin);
r = readRevision({ max_price_per_night: 120, price_currency: 'GBP', evidence: { price: '120 £' } }, { ...ctx, text: 'less than 120 £ per night' }); assert.equal(r.changes.price.orig.cur, 'GBP');
r = readRevision({ origin_city: 'London', origin_iata: 'LON', evidence: { origin: 'لندن' } }, { ...ctx, text: 'از لندن می‌رویم' }); assert.equal(r.changes.origin, 'London');
// no anime, only advice: stay style kept, anime stays empty, the model's own answer is passed on
r = readRevision({ stay_styles: ['capsule-cyberpunk'], anime_titles: [], answer: 'Capsule hotels in Shinjuku suit that look.', clarify: 'When do you want to go?', evidence: { stay: 'cyberpunk hotels' } }, { ...ctx, text: 'I want cyberpunk hotels' });
assert.deepEqual(r.changes.stay, ['Capsule / Cyberpunk']); assert.ok(!r.changes.anime); assert.match(r.answer, /Capsule/); assert.match(r.clarify, /When/);
// local fallback without the model
const lc = { ...ctx, parseDates: () => ({ from: new Date('2027-02-05T00:00:00Z'), to: new Date('2027-02-05T00:00:00Z') }) };
r = readLocal('I prefer Feb 5 departure from london', lc); assert.equal(r.changes.origin, 'london'); assert.ok(r.changes.dates.from);
assert.deepEqual(readLocal('hello there', { ...ctx, parseDates: () => ({}) }).changes, {});
console.log('revise: all checks passed');
