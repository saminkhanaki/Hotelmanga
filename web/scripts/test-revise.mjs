import assert from 'node:assert/strict';
import { readRevision, readLocal, whatNext } from '../src/planner/revise.js';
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
r = readRevision({ max_price_per_night: 90, culture_mix: 'equal_mix' }, ctx); assert.equal(r.changes.price.n, 90); assert.equal(whatNext(r.changes, 8), 'sketches'); assert.equal(whatNext(r.changes, 5), 'noted');
r = readRevision({ origin_city: 'Istanbul' }, ctx); assert.equal(whatNext(r.changes, 9), 'flights');
// garbage values are dropped
r = readRevision({ min_days: 99, men: -3, cabin: ['Space'], stay_styles: ['x'] }, ctx); assert.deepEqual(r.changes, {});
// the full sentence from the anime step: "2 weeks in april, demon slayer, for a couple, from Chicago, economy, mid hotels under 110"
r = readRevision({ earliest_start: '2027-04-01', latest_start: '2027-04-30', min_days: 14, max_days: 14, adults: 2, origin_city: 'Chicago', origin_iata: 'CHI', cabin: ['Economy'], hotel_tier: 'mid', max_price_per_night: 110, anime_titles: ['Demon Slayer'] }, { ...ctx, iataOf: (s) => ({ chi: 'CHI' })[String(s).toLowerCase()] || ctx.iataOf(s) });
assert.equal(r.changes.origin, 'CHI'); assert.equal(r.changes.dates.min, 14); assert.equal(r.changes.dates.to.toISOString().slice(0, 10), '2027-04-30');
assert.deepEqual([r.changes.travellers.men, r.changes.travellers.women], [1, 1]); assert.deepEqual(r.changes.cabin, ['Economy']); assert.equal(r.changes.price.n, 110); assert.deepEqual(r.changes.anime, ['Demon Slayer']);
// a greeting changes nothing and gets a question
r = readRevision({ clarify: 'Hi! Which trip would you like to plan?', anime_titles: [] }, ctx); assert.deepEqual(r.changes, {}); assert.match(r.clarify, /Which trip/);
// local fallback without the model
const lc = { ...ctx, parseDates: () => ({ from: new Date('2027-02-05T00:00:00Z'), to: new Date('2027-02-05T00:00:00Z') }) };
r = readLocal('I prefer Feb 5 departure from london', lc); assert.equal(r.changes.origin, 'london'); assert.ok(r.changes.dates.from);
assert.deepEqual(readLocal('hello there', { ...ctx, parseDates: () => ({}) }).changes, {});
console.log('revise: all checks passed');
