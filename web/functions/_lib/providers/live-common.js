// Helpers shared by the live flight providers (Sky Scrapper, SerpApi, later Kayak...).
// Common result of run(): {provider, state:'ok'|'none'|'loading'|'capped'|'unknown_airport', offers:[{depart, return, price, out:Leg, back:Leg|null}],
//   passengers, priceIs:'total'|'per_person'|'unknown', quota:{used,cap,label?}, notes, checked_at, fromCache?, cachedAt?}
// Leg = {from, to, departAt, arriveAt (local airport time "YYYY-MM-DDTHH:MM:SS"), durationMin, stops, airline}
/** Lists sometimes arrive as objects, null or not at all: always give back a plain array. */
export const asList = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []);
