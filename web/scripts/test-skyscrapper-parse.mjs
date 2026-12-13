// Offline test (no requests): odd response shapes must never crash the parser.   node scripts/test-skyscrapper-parse.mjs
import { normalise, asList } from '../functions/_lib/providers/skyscrapper.js';
const it = { price: { raw: 100 }, legs: [{ departure: 'a', arrival: 'b' }, { departure: 'c', arrival: 'd' }] };
const cases = {
  array: { data: { itineraries: [it] } }, object: { data: { itineraries: { a: it } } }, missing: { data: {} }, nullIts: { data: { itineraries: null } },
  noData: {}, nullAll: null, string: { data: { itineraries: 'x' } }, legsObject: { data: { itineraries: [{ price: { raw: 5 }, legs: { 0: it.legs[0], 1: it.legs[1] } }] } }, nullItem: { data: { itineraries: [null, it] } },
};
let bad = 0;
for (const [k, v] of Object.entries(cases)) { try { const n = normalise(v, '2027-01-01', '2027-01-10'); console.log('ok  ', k, n.offers.length); } catch (e) { bad++; console.log('FAIL', k, e.message); } }
console.log(asList(undefined).length === 0 && asList('x').length === 0 ? 'asList ok' : 'asList FAIL');
process.exit(bad ? 1 : 0);
