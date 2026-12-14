// Haiku-assisted itinerary layout. Pure functions, no DOM, so they can be tested (scripts/test-itinerary.mjs).
// Haiku only chooses WHICH supplied places go on which day and in what order. It never supplies a place of its own:
// every id it returns is checked against the pool we gave it (data bank first). The fixed rules then re-check each day
// (rides, transit minutes, day length, arrival/departure window) and the wishes (places of the anime the visitor chose)
// must all stay in the plan. A day that fails any check keeps the engine's own layout.

export const DAY_END = 21 * 60;

/** Re-time an ordered list of real places like the engine does: lunch from 12:15, dinner from 17:45, 15 min between places. */
export function retime(real, startMin, { gap = 15 } = {}) {
  let t = startMin, lunched = startMin >= 13 * 60, dined = false; const out = [];
  for (const it of real) {
    if (!lunched && t >= 12 * 60 + 15) { out.push({ meal: 'Lunch', t, m: 60, n: 'Lunch', pr: 'about ¥1,000-1,500 per person' }); t += 75; lunched = true; }
    if (!dined && t >= 17 * 60 + 45) { const dt = Math.max(t, 18 * 60 + 15); out.push({ meal: 'Dinner', t: dt, m: 75, n: 'Dinner', pr: 'about ¥2,500-4,000 per person' }); t = dt + 90; dined = true; }
    out.push({ ...it, t }); t += it.m + gap;
  }
  if (!dined && t <= 19 * 60) { const dt = Math.max(t, 18 * 60 + 15); out.push({ meal: 'Dinner', t: dt, m: 75, n: 'Dinner', pr: 'about ¥2,500-4,000 per person' }); t = dt + 90; }
  return { items: out, end: t };
}

/** What Haiku gets for one region (a stay base): its days with the engine's layout, plus extra candidates from the same data bank. */
export function buildRequest(region) {
  return {
    region: region.city, limit_min: DAY_END,
    days: region.days.map((d) => ({ day: d.n, start_min: d.start, must_keep: d.items.filter((i) => i.hit).map((i) => i.id), places: d.items.map((i) => i.id) })),
    places: region.pool.map((p) => ({ id: p.id, name: p.n, minutes: p.m, area: p.cid, anime: !!p.hit, source: 'data_bank' })),
    gap: region.pool.length < region.days.length * 3, // not enough candidates in the data bank: the live place lookup covers the gap
  };
}

/**
 * Check Haiku's answer for one region.
 * region: {days:[{n,start,items,areas?}], pool:[{id,n,m,cid,hit}], ridesOf:(cids)=>({n,min}), maxRides, maxMin}
 * res: {days:[{day, ids:[...], why}]}
 * Returns {days:[{n, items, end, rides, why, areas}], rejected:[{day, reason}]} - only days that passed.
 */
export function validate(res, region) {
  const rejected = [], accepted = [];
  const byId = new Map(region.pool.map((p) => [p.id, p]));
  for (const d of region.days) for (const i of d.items) if (i.id && !byId.has(i.id)) byId.set(i.id, i);
  const proposed = Array.isArray(res && res.days) ? res.days : [];
  const mine = new Map(region.days.map((d) => [d.n, d]));
  const seen = new Set(), claimed = new Map();
  for (const pd of proposed) {
    const d = mine.get(Number(pd && pd.day)); if (!d) { rejected.push({ day: pd && pd.day, reason: 'unknown day' }); continue; }
    const ids = Array.isArray(pd.ids) ? pd.ids.map(String) : [];
    if (!ids.length) { rejected.push({ day: d.n, reason: 'empty' }); continue; }
    if (new Set(ids).size !== ids.length) { rejected.push({ day: d.n, reason: 'repeated place' }); continue; }
    const bad = ids.find((id) => !byId.has(id)); if (bad) { rejected.push({ day: d.n, reason: 'place not supplied: ' + bad }); continue; }
    claimed.set(d.n, { d, ids, why: String(pd.why || '').slice(0, 220) });
  }
  // a place may be used once in the whole region
  const count = new Map(); for (const { ids } of claimed.values()) ids.forEach((id) => count.set(id, (count.get(id) || 0) + 1));
  // places on days Haiku did not touch stay where they are
  const untouched = new Set(); for (const d of region.days) if (!claimed.has(d.n)) d.items.forEach((i) => i.id && untouched.add(i.id));
  for (const [n, c] of [...claimed]) {
    if (c.ids.some((id) => count.get(id) > 1 || untouched.has(id))) { rejected.push({ day: n, reason: 'place used twice' }); claimed.delete(n); }
  }
  // wishes: every place of the visitor's anime that was in these days must still be somewhere in the region
  const wishes = region.days.flatMap((d) => d.items.filter((i) => i.hit).map((i) => i.id));
  const keptAll = new Set([...untouched]); for (const c of claimed.values()) c.ids.forEach((id) => keptAll.add(id));
  const lost = wishes.filter((id) => !keptAll.has(id));
  // if wishes would be lost, only accept the days that do not touch the lost ones' original days
  if (lost.length) {
    for (const [n, c] of [...claimed]) { const own = c.d.items.filter((i) => i.hit).map((i) => i.id); if (own.some((id) => lost.includes(id))) { rejected.push({ day: n, reason: 'would drop a place of your anime' }); claimed.delete(n); } }
  }
  for (const [n, c] of claimed) {
    const real = c.ids.map((id) => byId.get(id));
    const areas = [...new Set(real.map((p) => p.cid))].map((cid) => ({ cid }));
    const rides = region.ridesOf(areas.map((a) => a.cid));
    if (rides.n > region.maxRides || rides.min > region.maxMin) { rejected.push({ day: n, reason: 'too much travel' }); continue; }
    const rt = retime(real.map((p) => ({ n: p.n, m: p.m, id: p.id, la: p.la, lo: p.lo, hit: !!p.hit, u: p.u, cid: p.cid })), c.d.start);
    if (rt.end > DAY_END + 60) { rejected.push({ day: n, reason: 'day too long' }); continue; }
    if (c.d.endBy != null && rt.items.filter((i) => !i.meal).some((i) => i.t + i.m > c.d.endBy)) { rejected.push({ day: n, reason: 'runs past the flight' }); continue; }
    accepted.push({ n, items: rt.items, end: rt.end, rides, why: c.why, areas });
  }
  // after removing rejected days the wish check must hold again
  const finalIds = new Set(); let dup = false;
  for (const d of region.days) { const a = accepted.find((x) => x.n === d.n); (a ? a.items : d.items).forEach((i) => { if (!i.id) return; if (finalIds.has(i.id)) dup = true; finalIds.add(i.id); }); }
  if (dup || wishes.some((id) => !finalIds.has(id))) return { days: [], rejected: [...rejected, ...accepted.map((a) => ({ day: a.n, reason: 'wish check failed' }))] };
  return { days: accepted, rejected };
}

/**
 * Check the plan structures Haiku proposed (which areas, how many nights each).
 * ctx: {candidates:{pf:{kind:'anime'|'culture'}}, total, maxRegions, routeOk:(pfs)=>bool, coverage:(regions)=>0..1, minCoverage}
 * res: {plans:[{name, why, pace, regions:[{pf, nights}]}]}
 * Only areas we supplied (they all have verified hotels), at least 2 nights per area, nights within the trip length,
 * a travel route with no leg over the limit, and enough of the visitor's anime covered. Returns {plans, rejected}.
 */
export function validatePlans(res, ctx) {
  const out = [], rejected = [], seen = new Set();
  const list = Array.isArray(res && res.plans) ? res.plans : [];
  for (const p of list.slice(0, 10)) {
    const name = String((p && p.name) || '').replace(/[<>]/g, '').slice(0, 40).trim();
    const regs = Array.isArray(p && p.regions) ? p.regions : [];
    const why = (reason) => rejected.push({ plan: name || '?', reason });
    if (!regs.length) { why('no areas'); continue; }
    const pfs = regs.map((r) => String(r && r.pf)); const nights = regs.map((r) => Math.round(Number(r && r.nights)));
    if (pfs.some((pf) => !ctx.candidates[pf])) { why('area not supplied'); continue; }
    if (new Set(pfs).size !== pfs.length) { why('area repeated'); continue; }
    if (nights.some((n) => !(n >= 2))) { why('less than 2 nights in an area'); continue; }
    if (pfs.some((pf, i) => ctx.candidates[pf].max_nights != null && nights[i] > ctx.candidates[pf].max_nights)) { why('more nights than the area has places for'); continue; }
    if (regs.length > ctx.maxRegions) { why('too many areas'); continue; }
    const sum = nights.reduce((a, b) => a + b, 0);
    if (sum > ctx.total || sum < Math.max(2, ctx.total - 3)) { why('nights do not match the trip length'); continue; }
    if (!ctx.routeOk(pfs)) { why('a leg is too long'); continue; }
    const regions = pfs.map((pf, i) => ({ pf, nights: nights[i] }));
    if (ctx.coverage(regions) < ctx.minCoverage) { why('covers too little of your anime'); continue; }
    const key = [...regions].sort((a, b) => a.pf.localeCompare(b.pf)).map((r) => r.pf + r.nights).join('|');
    if (seen.has(key)) { why('same as another plan'); continue; }
    seen.add(key);
    out.push({ name: name || 'Plan', why: String((p && p.why) || '').replace(/[<>]/g, '').slice(0, 240), pace: p && p.pace === 'relaxed' ? 'relaxed' : 'normal', regions });
    if (out.length === 3) break;
  }
  return { plans: out, rejected };
}

/** Shorten per-area day counts until they fit `limit` days: take a day from the longest area (never below 2 days); if every area is at 2, drop the last area. Returns the new counts (an area dropped = 0). */
export function trimToTotal(lens, limit, minDays = 2) {
  const out = lens.slice(); const sum = () => out.reduce((a, b) => a + b, 0);
  let guard = 200;
  while (sum() > limit && guard-- > 0) {
    let bi = -1; out.forEach((n, i) => { if (n > minDays && (bi < 0 || n > out[bi])) bi = i; });
    if (bi >= 0) { out[bi]--; continue; }
    let li = -1; out.forEach((n, i) => { if (n > 0) li = i; }); if (li < 0) break;
    out[li] = 0;
  }
  return out;
}
