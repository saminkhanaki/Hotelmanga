// Offline test (no requests): SerpApi Google Flights parser on the documented shape and on odd shapes.   node scripts/test-serpapi-parse.mjs
import { normalise, legOf } from '../functions/_lib/providers/serpapi.js';
const seg = (a, at, z, zt, air, fn) => ({ departure_airport: { id: a, time: at }, arrival_airport: { id: z, time: zt }, duration: 600, airline: air, flight_number: fn });
const out = { best_flights: [{ flights: [seg('LHR', '2027-02-06 11:00', 'IST', '2027-02-06 16:30', 'Turkish Airlines', 'TK 1980'), seg('IST', '2027-02-06 18:00', 'HND', '2027-02-07 12:55', 'Turkish Airlines', 'TK 198')], layovers: [{ id: 'IST', duration: 90 }], total_duration: 1255, price: 1400, departure_token: 'tok' }], other_flights: [{ flights: [seg('LHR', '2027-02-06 10:00', 'HND', '2027-02-07 07:00', 'ANA', 'NH 212')], total_duration: 840, price: 2100, departure_token: 't2' }] };
const back = { other_flights: [{ flights: [seg('HND', '2027-02-18 10:00', 'LHR', '2027-02-18 15:30', 'JAL', 'JL 43')], total_duration: 810, price: 1500 }] };
let bad = 0; const check = (name, cond) => { console.log(cond ? 'ok  ' : 'FAIL', name); if (!cond) bad++; };
const n = normalise(out, back, '2027-02-06', '2027-02-18'), o = n.offers[0];
check('cheapest outbound picked, round-trip price taken from return answer', o && o.price === 1500);
check('outbound times, 1 stop, airline', o.out.departAt === '2027-02-06T11:00:00' && o.out.arriveAt === '2027-02-07T12:55:00' && o.out.stops === 1 && o.out.airline === 'Turkish Airlines' && o.out.to === 'HND');
check('return leg departs Japan', o.back.from === 'HND' && o.back.departAt === '2027-02-18T10:00:00');
check('no return answer: outbound price, back null', normalise(out, null, 'a', 'b').offers[0].price === 1400 && normalise(out, null, 'a', 'b').offers[0].back === null);
for (const [k, v] of Object.entries({ empty: {}, nullAll: null, objectLists: { best_flights: { a: out.best_flights[0] } }, noFlights: { best_flights: [{ price: 5 }] }, stringLists: { best_flights: 'x', other_flights: 7 }, badPrice: { best_flights: [{ flights: [], price: 'x' }] } })) { try { normalise(v, v, 'a', 'b'); check('no crash: ' + k, true); } catch (e) { check('no crash: ' + k + ' ' + e.message, false); } }
check('legOf without flights', legOf({}) === null);
process.exit(bad ? 1 : 0);
