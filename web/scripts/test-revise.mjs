import assert from 'node:assert/strict';
import { normalizeTime, maskTime, genderGroup, genderOk, GENDER_WHY, readFlightTimes, checkFlightTimes, fmtEventRange, readRevision, readLocal, whatNext, moneyFrom, startsToCatch, scanAnime } from '../src/planner/revise.js';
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
r = readRevision({ cabin: ['Economy'], evidence: { cabin: 'business' } }, { ...ctx, text: 'economy please' }); assert.ok(!r.changes.cabin); r = readRevision({ cabin: ['Economy'], evidence: {} }, { ...ctx, text: 'hello' }); assert.ok(!r.changes.cabin);
r = readRevision({ max_price_per_night: 120, price_currency: 'GBP', evidence: { price: '120 £' } }, { ...ctx, text: 'less than 120 £ per night' }); assert.equal(r.changes.price.orig.cur, 'GBP');
r = readRevision({ origin_city: 'London', origin_iata: 'LON', evidence: { origin: 'لندن' } }, { ...ctx, text: 'از لندن می‌رویم' }); assert.equal(r.changes.origin, 'London');
// no anime, only advice: stay style kept, anime stays empty, the model's own answer is passed on
r = readRevision({ stay_styles: ['capsule-cyberpunk'], anime_titles: [], answer: 'Capsule hotels in Shinjuku suit that look.', clarify: 'When do you want to go?', evidence: { stay: 'cyberpunk hotels' } }, { ...ctx, text: 'I want cyberpunk hotels' });
assert.deepEqual(r.changes.stay, ['Capsule / Cyberpunk']); assert.ok(!r.changes.anime); assert.match(r.answer, /Capsule/); assert.match(r.clarify, /When/);
// ---- regression: realistic messages must keep their stated details, whatever shape the model's evidence has
const M1 = 'I wanna trip to Japan in February. for about 2 weeks and i want to see 3-5 different cities. also jujutsu kaisen and love live sunshine are my favorite animes';
const base1 = { earliest_start: '2027-02-01', latest_start: '2027-02-28', min_days: 14, max_days: 14, cities_min: 3, cities_max: 5, anime_titles: ['Jujutsu Kaisen', 'Love Live! Sunshine!!'] };
const ev1 = { dates: 'in February. for about 2 weeks', cities: '3-5 different cities', anime: 'jujutsu kaisen and love live sunshine' };
const shapes = { exact: ev1, 'json string': JSON.stringify(ev1), shortened: { dates: 'February', cities: '3-5 cities', anime: 'jujutsu kaisen' }, 'upper/punct': { dates: 'IN FEBRUARY, for about 2 weeks!', cities: '3-5 different cities.', anime: 'Jujutsu Kaisen and Love Live Sunshine' }, 'list form': [{ field: 'dates', quote: 'February' }, { field: 'cities', quote: '3-5 different cities' }, { field: 'anime', quote: 'jujutsu kaisen' }], 'all-null evidence': { dates: null, cities: null, anime: null }, 'no evidence at all': undefined };
for (const [name, evidence] of Object.entries(shapes)) {
  const x = readRevision({ ...base1, evidence }, { ...ctx, text: M1 });
  assert.ok(x.changes.dates && x.changes.dates.min === 14 && iso(x.changes.dates.from) === '2027-02-01', name + ': dates');
  assert.deepEqual(x.changes.cities, { min: 3, max: 5 }, name + ': cities');
  assert.deepEqual(x.changes.anime, ['Jujutsu Kaisen', 'Love Live! Sunshine!!'], name + ': anime');
  assert.equal(x.changes.origin, undefined, name + ': origin stays empty');
}
// invented fields are still dropped in every shape (origin never said)
for (const evidence of [{ origin: 'Sydney', dates: 'February' }, { dates: 'February' }, undefined, '{"dates":"February"}']) {
  const x = readRevision({ ...base1, origin_city: 'Sydney', origin_iata: 'SYD', evidence }, { ...ctx, text: M1, iataOf: (z) => ({ sydney: 'SYD', syd: 'SYD' })[String(z).toLowerCase()] || null });
  assert.equal(x.changes.origin, undefined, 'origin Sydney must be dropped: ' + JSON.stringify(evidence));
}
// earlier screenshots
const M3 = '2 weeks in april, demon slayer, for a couple, departure from Chicago with an economy flight and mid range hotels like less than 110 $/night';
let x3 = readRevision({ earliest_start: '2027-04-01', latest_start: '2027-04-30', min_days: 14, max_days: 14, adults: 2, origin_city: 'Chicago', origin_iata: 'CHI', cabin: ['Economy'], hotel_tier: 'mid', max_price_per_night: 110, price_currency: 'USD', anime_titles: ['Demon Slayer'], evidence: { dates: '2 weeks in april', travellers: 'a couple', origin: 'from Chicago', cabin: 'economy flight', price: 'less than 110 $/night', anime: 'demon slayer' } }, { ...ctx, text: M3, iataOf: (z) => ({ chi: 'CHI', chicago: 'CHI' })[String(z).toLowerCase()] || null });
assert.deepEqual(Object.keys(x3.changes).sort(), ['anime', 'cabin', 'dates', 'origin', 'price', 'travellers']);
const M4 = 'March, love live sunshine, a couple from london, economy, less than 120 GBP/night';
let x4 = readRevision({ earliest_start: '2027-03-01', latest_start: '2027-03-31', adults: 2, origin_city: 'London', cabin: ['Economy'], max_price_per_night: 120, price_currency: 'GBP', anime_titles: ['Love Live! Sunshine!!'], evidence: { dates: 'March', travellers: 'a couple', origin: 'london', cabin: 'economy', price: '120 GBP/night', anime: 'love live sunshine' } }, { ...ctx, text: M4 });
assert.equal(x4.changes.price.orig.cur, 'GBP'); assert.equal(x4.changes.origin, 'London'); assert.ok(x4.changes.anime);
// Persian chat: an answer with no fields passes straight through
let x5 = readRevision({ answer: 'بله، فارسی بلدم. چه سفری مد نظر دارید؟', evidence: {} }, { ...ctx, text: 'فارسی هم بلدی؟' }); assert.match(x5.answer, /بله/);
// when the model returns nothing usable, titles are still found by name
const titles = ['Demon Slayer', 'Jujutsu Kaisen', 'Love Live! Sunshine!!', 'One Piece'];
assert.deepEqual(scanAnime(M1, titles), ['Jujutsu Kaisen', 'Love Live! Sunshine!!']); assert.deepEqual(scanAnime('hi there', titles), []); assert.deepEqual(scanAnime('I love jujutsi Kaisen and Love live sunshine', titles), ['Jujutsu Kaisen', 'Love Live! Sunshine!!']);
// ---- flight times: the typed sentence from the screenshot fills arrival; the confirmed four values drive the plan
let ft = readFlightTimes({ arrival_date: '2027-02-09', arrival_time: '18:10', departure_date: null, departure_time: null, evidence: { arrival: 'land in japan on 18:10 same day', departure: null } }, { ...ctx, text: 'no it is just first leg. i departure at 6:20 9 feb and will land in japan on 18:10 same day' });
assert.deepEqual(ft.arrival, { date: '2027-02-09', time: '18:10' }); assert.deepEqual(ft.departure, { date: null, time: null });
ft = readFlightTimes({ arrival_date: '2027-02-09', arrival_time: '18:10', departure_date: '2027-02-23', departure_time: '9:05', evidence: { arrival: 'something else entirely', departure: 'leave 23 Feb 9:05' } }, { ...ctx, text: 'arrive 9 Feb 18:10, leave 23 Feb 9:05' });
assert.equal(ft.arrival.date, null, 'a quote that is not in the text drops that side'); assert.equal(ft.departure.time, '09:05');
ft = readFlightTimes({ arrival_date: '2026-01-01', arrival_time: '25:99' }, { ...ctx }); assert.deepEqual(ft.arrival, { date: null, time: null });
ft = readFlightTimes({ answer: 'I understood arrival 9 Feb 18:10; departure is still missing.' }, { ...ctx, text: 'did you understand?' }); assert.match(ft.answer, /still missing/);
let ck = checkFlightTimes({ arrDate: '2027-02-09', arrTime: '18:10', depDate: '2027-02-23', depTime: '09:05' }); assert.ok(ck.ok); assert.equal(ck.days, 14); assert.equal(ck.arrH, 18 + 10 / 60);
assert.ok(!checkFlightTimes({ arrDate: '2027-02-09', arrTime: '', depDate: '2027-02-23', depTime: '09:05' }).ok); assert.ok(!checkFlightTimes({ arrDate: '2027-02-09', arrTime: '10:00', depDate: '2027-02-10', depTime: '09:05' }).ok);
// event ranges that cross a new year show the years
const f1 = (d) => d.toISOString().slice(5, 10), f2 = (d) => d.toISOString().slice(0, 10);
assert.equal(fmtEventRange(new Date('2026-10-17T00:00:00Z'), new Date('2027-02-14T00:00:00Z'), f1, f2), '2026-10-17 to 2027-02-14'); assert.equal(fmtEventRange(new Date('2027-03-20T00:00:00Z'), new Date('2027-03-22T00:00:00Z'), f1, f2), '03-20 to 03-22');
// ---- gender: never guessed; unknown means only hotels without a gender restriction
assert.equal(genderGroup({ men: null, women: null, adultsOnly: 1 }), 'unknown'); assert.equal(genderGroup({ men: 1, women: 1 }), 'mixed'); assert.equal(genderGroup({ men: 0, women: 2 }), 'women'); assert.equal(genderGroup({ men: 1, women: 0 }), 'men'); assert.equal(genderGroup({}), 'unknown');
for (const pol of [null, undefined, 'mixed']) for (const g of ['unknown', 'women', 'men', 'mixed']) assert.ok(genderOk(pol, g));
assert.ok(!genderOk('women-only', 'unknown')); assert.ok(!genderOk('men-only', 'unknown')); assert.ok(!genderOk('women-only', 'mixed')); assert.ok(!genderOk('women-only', 'men')); assert.ok(genderOk('women-only', 'women')); assert.ok(genderOk('men-only', 'men'));
assert.match(GENDER_WHY, /gender restrictions/); assert.match(GENDER_WHY, /do not have to say/);
// ---- 24-hour times, whatever the browser locale
for (const [a, b] of [['14:35', '14:35'], ['1435', '14:35'], ['9:05', '09:05'], ['905', '09:05'], ['6.20', '06:20'], ['18', '18:00'], ['6:20pm', '18:20'], ['12:05am', '00:05'], ['12pm', '12:00'], ['0000', '00:00'], [' 23:59 ', '23:59']]) assert.equal(normalizeTime(a), b, a);
for (const bad of ['24:00', '12:60', 'abc', '', null, '1:2:3', '99']) assert.equal(normalizeTime(bad), null, String(bad));
assert.equal(maskTime('1435'), '14:35'); assert.equal(maskTime('14'), '14'); assert.equal(maskTime('1'), '1'); assert.equal(maskTime('14:3a5'), '14:35'); assert.equal(maskTime('143599'), '14:35'); assert.equal(maskTime('905'), '9:05'); assert.equal(maskTime('9:05'), '9:05'); assert.equal(maskTime('620'), '6:20'); assert.equal(maskTime('0620'), '06:20'); assert.equal(normalizeTime(maskTime('905')), '09:05'); assert.equal(normalizeTime(maskTime('1810')), '18:10');
assert.ok(checkFlightTimes({ arrDate: '2027-02-09', arrTime: normalizeTime('1810'), depDate: '2027-02-23', depTime: normalizeTime('905') }).ok);
// local fallback without the model
const lc = { ...ctx, parseDates: () => ({ from: new Date('2027-02-05T00:00:00Z'), to: new Date('2027-02-05T00:00:00Z') }) };
r = readLocal('I prefer Feb 5 departure from london', lc); assert.equal(r.changes.origin, 'london'); assert.ok(r.changes.dates.from);
assert.deepEqual(readLocal('hello there', { ...ctx, parseDates: () => ({}) }).changes, {});
console.log('revise: all checks passed');

// flexible month options start near today, never in the past
{
  const { flexMonths } = await import('../src/planner/revise.js');
  let f = flexMonths(new Date(Date.UTC(2026, 11, 14)));
  assert.deepEqual(f.map((x) => x.label), ['December 2026', 'January 2027', 'February 2027', 'March 2027']);
  assert.equal(f[0].start.toISOString().slice(0, 10), '2026-12-24'); assert.equal(f[1].start.toISOString().slice(0, 10), '2027-01-10');
  f = flexMonths(new Date(Date.UTC(2026, 11, 20))); assert.equal(f[0].label, 'January 2027');
  f = flexMonths(new Date(Date.UTC(2027, 5, 1))); assert.equal(f[0].label, 'June 2027'); assert.equal(f[0].start.toISOString().slice(0, 10), '2027-06-11');
  f = flexMonths(new Date(Date.UTC(2026, 10, 25)), 4); assert.deepEqual(f.map((x) => x.label), ['December 2026', 'January 2027', 'February 2027', 'March 2027']);
  console.log('flexMonths ok');
}
{
  const { flexLenFrom, FLEX_MIN, FLEX_LENS } = await import('../src/planner/revise.js');
  assert.equal(FLEX_MIN, 7); assert.deepEqual(FLEX_LENS.map(flexLenFrom), [7, 10, 14, 21]);
  assert.equal(flexLenFrom('2 weeks'), 14); assert.equal(flexLenFrom('3 days'), 3); assert.equal(flexLenFrom('a week'), 7); assert.equal(flexLenFrom('about ten'), null);
  console.log('flexLen ok');
}
