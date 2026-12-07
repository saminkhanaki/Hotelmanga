// HotelManga plan engine (v0.1, first test version).
// Pure functions: no network, no LLM, no randomness except a seeded one. Runs in the browser and in Node.
// Input: data/index.json (only verified records) + a brief. Output: plan skeletons with ids from the index only.
// Rules from Part-4 design: bases of 2+ nights, hotel picked by the clusters it covers, comfort limits per day,
// code decides what is in the plan, the LLM never adds places.

export const PACE_BUDGET = { relaxed: 240, balanced: 360, packed: 480 }; // visit minutes per normal day
const LIGHT_BUDGET = 150; // arrival / departure / lodging-change days
const MAX_BASE_NIGHTS = 5;

export const DEFAULT_BRIEF = {
  anime_ids: [], culture_mix: 'mostly_anime', stay_categories: [], nights: 7, month: null, start_date: null,
  adults: 2, children: 0, price_bands: ['mid', 'premium'], pace: 'balanced', transport: 'rail_taxi', origin: null,
};
const MIX_SHARE = { anime_only: 0, mostly_anime: 0.25, equal_mix: 0.5 };

// ---------- small helpers ----------
export function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function km(a, b) { const R = 6371, r = (x) => (x * Math.PI) / 180; const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
/** Approximate rail time between two points (shinkansen/limited express blend). Always shown as "about". */
export function railMinutes(distKm) { return Math.round(25 + distKm * 0.55); }

export function buildLookup(index) {
  const L = { places: new Map(index.locations.map((p) => [p.id, p])), hotels: new Map(index.hotels.map((h) => [h.id, h])), clusters: new Map(index.clusters.map((c) => [c.id, c])), anime: new Map(index.anime.map((a) => [a.id, a])) };
  L.clusterHotels = new Map(); // cluster id -> [{hotel, role, distance_km, mode}]
  for (const h of index.hotels) for (const l of h.clusters ?? []) {
    if (!L.clusterHotels.has(l.cluster_id)) L.clusterHotels.set(l.cluster_id, []);
    L.clusterHotels.get(l.cluster_id).push({ hotel: h, ...l });
  }
  return L;
}

// ---------- day units: a cluster's places cut into day-sized chunks ----------
function orderByNearest(places) {
  if (places.length < 3) return places;
  const left = places.slice(); const out = [left.shift()];
  while (left.length) { const last = out[out.length - 1]; let bi = 0, bd = 1e9; left.forEach((p, i) => { const d = km(last, p); if (d < bd) { bd = d; bi = i; } }); out.push(left.splice(bi, 1)[0]); }
  return out;
}
function chunk(places, budget) {
  const out = []; let cur = [], used = 0;
  for (const p of orderByNearest(places)) {
    const m = p.visit_minutes || 60;
    if (cur.length && (used + m > budget * 1.15 || cur.length >= 6)) { out.push(cur); cur = []; used = 0; }
    cur.push(p); used += m;
  }
  if (cur.length) out.push(cur);
  return out;
}

function makeUnits(L, brief, budget) {
  const want = new Set(brief.anime_ids);
  const units = [];
  for (const c of L.clusters.values()) {
    const ps = c.place_ids.map((id) => L.places.get(id)).filter(Boolean);
    const match = want.size ? ps.filter((p) => (p.anime_ids ?? []).some((a) => want.has(a))) : ps.filter((p) => (p.anime_ids ?? []).length);
    if (!match.length) continue;
    chunk(match, budget).forEach((pl, i) => units.push({ cluster: c.id, part: i, places: pl, score: pl.reduce((s, p) => s + 1 + Math.min(2, (p.anime_ids ?? []).filter((a) => want.has(a)).length) + (p.match_confidence === 'official' ? 0.5 : 0), 0), minutes: pl.reduce((s, p) => s + (p.visit_minutes || 60), 0), kind: 'anime' }));
  }
  return units;
}

/** Non-anime / culture filler: places of the same clusters that do not carry the chosen anime. */
function fillerUnits(L, brief, clusterIds, budget, used) {
  const want = new Set(brief.anime_ids);
  const units = [];
  for (const cid of clusterIds) {
    const c = L.clusters.get(cid);
    if (c.area !== 'urban') continue; // culture days stay in cities (no surprise car days)
    const ps = c.place_ids.map((id) => L.places.get(id)).filter((p) => p && !used.has(p.id) && !(p.anime_ids ?? []).some((a) => want.has(a)));
    if (ps.length) chunk(ps, budget).forEach((pl, i) => units.push({ cluster: cid, part: 100 + i, places: pl, score: 0, minutes: pl.reduce((s, p) => s + (p.visit_minutes || 60), 0), kind: 'culture' }));
  }
  return units;
}

// ---------- hotels ----------
function hotelFit(h, brief, relax) {
  let s = (h.base_score?.total ?? 50) / 100;
  if (!relax.categories && brief.stay_categories.length) s += (h.categories ?? []).some((c) => brief.stay_categories.includes(c)) ? 2 : -3;
  if (!relax.price && brief.price_bands.length) s += brief.price_bands.includes(h.price_band) ? 1.5 : -2;
  if (brief.children > 0 && (h.categories ?? []).includes('capsule-cyberpunk')) s -= 5;
  return s;
}

function bestBase(L, brief, units, relax) {
  const cand = new Map();
  for (const u of units) for (const l of L.clusterHotels.get(u.cluster) ?? []) {
    const e = cand.get(l.hotel.id) ?? { hotel: l.hotel, covered: [], total: 0 };
    if (!e.covered.includes(u)) { e.covered.push(u); e.total += u.score * (l.role === 'home' ? 1 : 0.55); }
    cand.set(l.hotel.id, e);
  }
  let best = null;
  for (const e of cand.values()) {
    const val = e.total + hotelFit(e.hotel, brief, relax) * Math.min(3, e.covered.length);
    if (!best || val > best.val) best = { ...e, val };
  }
  return best;
}

function linkOf(L, hotelId, clusterId) { return (L.clusterHotels.get(clusterId) ?? []).find((l) => l.hotel.id === hotelId); }

/** Up to 3 hotel options for a base: those covering the base's clusters, best fit first. */
function hotelOptions(L, brief, base, relax) {
  const cids = [...new Set(base.units.map((u) => u.cluster))];
  const rows = [];
  for (const h of L.hotels.values()) {
    const links = cids.map((c) => linkOf(L, h.id, c)).filter(Boolean);
    if (!links.length) continue;
    rows.push({ h, covered: links.length, val: links.reduce((s, l) => s + (l.role === 'home' ? 1 : 0.55), 0) * 2 + hotelFit(h, brief, relax) });
  }
  rows.sort((a, b) => b.val - a.val || a.h.id.localeCompare(b.h.id));
  return rows.slice(0, 3).map((r) => r.h.id);
}

// ---------- transport per day ----------
function dayTransport(L, hotelId, unit) {
  const l = linkOf(L, hotelId, unit.cluster);
  const c = L.clusters.get(unit.cluster);
  const mode = l?.mode ?? c.mode;
  const d = l?.distance_km ?? 0;
  if (mode === 'car_taxi') return { mode: 'car_taxi', minutes: Math.round(10 + d * 1.2), rides: 1, note: `Outside the city: about ${Math.round(10 + d * 1.2)} min each way by rental car or taxi from your stay.` };
  const m = d < 1 ? 10 : Math.round(12 + d * 3);
  return { mode: 'walk_transit', minutes: m, rides: d < 1 ? 0 : 1 + (d > 9 ? 1 : 0), note: d < 1 ? 'On foot from your stay.' : `About ${m} min each way by train or metro.` };
}

// ---------- main ----------
export function nightsFor(brief) { return Math.max(2, Math.min(21, Math.round(brief.nights || 7))); }

/**
 * buildPlan(index, brief, variant, seed) -> plan skeleton
 * variant: 'max_anime' (most anime) | 'balanced' | 'easy' (fewer places per day, mostly urban)
 */
export function buildPlan(index, brief0, variant = 'balanced', seed = 1, lookup) {
  const L = lookup ?? buildLookup(index);
  const brief = { ...DEFAULT_BRIEF, ...brief0 };
  const nights = nightsFor(brief);
  const days = nights + 1;
  const rnd = mulberry32(seed);
  const pace = variant === 'easy' ? 'relaxed' : variant === 'max_anime' ? 'packed' : brief.pace;
  const budget = PACE_BUDGET[pace] ?? 360;
  const relaxed = []; const warnings = [];

  let units = makeUnits(L, brief, budget);
  if (variant === 'easy') units = units.filter((u) => L.clusters.get(u.cluster).area === 'urban' || units.length < 6);
  if (brief.transport === 'rail_only') { const k = units.filter((u) => L.clusters.get(u.cluster).mode !== 'car_taxi'); if (k.length) { if (k.length < units.length) warnings.push('Some areas are outside the cities and need a car or taxi. You chose rail only, so they were left out.'); units = k; } }
  units.forEach((u) => { u.score += rnd() * 0.3; if (variant === 'easy' && L.clusters.get(u.cluster).mode === 'car_taxi') u.score *= 0.6; });
  if (!units.length) return { ok: false, reason: 'no_places', brief, warnings: ['No verified places in the data bank match this choice yet.'] };

  const fullDays = units.length; // days the chosen anime fill by themselves
  const wanted = Math.max(1, Math.round(days * (1 - MIX_SHARE[brief.culture_mix] ?? 0)));
  const animeCap = Math.max(1, Math.min(days - 1, wanted));

  // 1) greedy bases
  let relax = { categories: false, price: false };
  const bases = []; let pool = units.slice(); let daysLeft = animeCap; const picked = [];
  while (pool.length && daysLeft > 0) {
    let b = bestBase(L, brief, pool, relax);
    if (!b) { // nobody links to the remaining clusters
      warnings.push('Some areas have no stay in our list yet and were left out.'); break;
    }
    b.covered.sort((x, y) => y.score - x.score);
    const take = b.covered.slice(0, Math.min(daysLeft, MAX_BASE_NIGHTS));
    bases.push({ hotelId: b.hotel.id, units: take });
    take.forEach((u) => { pool = pool.filter((x) => x !== u); picked.push(u); }); daysLeft -= take.length;
  }
  if (!bases.length) return { ok: false, reason: 'no_hotels', brief, warnings: ['No stay in our list is close enough to these places yet.'] };

  // 2) hotel options per base, relaxing filters in the documented order (categories, then price)
  for (const b of bases) {
    let opts = hotelOptions(L, brief, b, relax);
    const fits = (id) => { const h = L.hotels.get(id); return (!brief.stay_categories.length || (h.categories ?? []).some((c) => brief.stay_categories.includes(c))) && (!brief.price_bands.length || brief.price_bands.includes(h.price_band)); };
    if (!opts.some(fits)) { const note = `No stay matching all your filters near ${L.clusters.get(b.units[0].cluster).name.split(' - ')[0]}; showing the closest alternatives.`; if (!relaxed.includes(note)) relaxed.push(note); }
    b.options = opts; b.hotelId = opts[0] ?? b.hotelId;
  }

  // 3) order bases: start at the one nearest Tokyo (arrival default), then nearest neighbour
  const pos = (b) => { const h = L.hotels.get(b.hotelId); return { lat: h.lat ?? L.clusters.get(b.units[0].cluster).centre.lat, lng: h.lng ?? L.clusters.get(b.units[0].cluster).centre.lng }; };
  const start = brief.arrival === 'osaka' ? { lat: 34.69, lng: 135.5 } : { lat: 35.68, lng: 139.77 };
  const left = bases.slice(); const ordered = [];
  let cur = start;
  while (left.length) { let bi = 0, bd = 1e9; left.forEach((b, i) => { const d = km(cur, pos(b)); if (d < bd) { bd = d; bi = i; } }); const nb = left.splice(bi, 1)[0]; ordered.push(nb); cur = pos(nb); }

  // 4) build the days; each base gets max(2, units) nights; trim/pad to the chosen nights
  let plannedNights = ordered.map((b) => Math.max(2, b.units.length));
  let sum = plannedNights.reduce((a, b) => a + b, 0);
  while (sum > nights && plannedNights.some((n, i) => n > 2 || (ordered.length > 1 && i === ordered.length - 1))) {
    let i = plannedNights.lastIndexOf(Math.max(...plannedNights));
    if (plannedNights[i] > 2) { plannedNights[i]--; if (ordered[i].units.length > plannedNights[i]) ordered[i].units.pop(); sum--; continue; }
    if (ordered.length > 1) { ordered.pop(); plannedNights.pop(); sum = plannedNights.reduce((a, b) => a + b, 0); warnings.push('Not enough nights for every area, so the lowest-scoring area was dropped.'); continue; }
    break;
  }
  let spare = nights - plannedNights.reduce((a, b) => a + b, 0);
  for (let i = 0; spare > 0; i = (i + 1) % ordered.length) { if (plannedNights[i] < MAX_BASE_NIGHTS + 6) { plannedNights[i]++; spare--; } else if (plannedNights.every((n) => n >= MAX_BASE_NIGHTS + 6)) break; }

  const usedPlaces = new Set(picked.flatMap((u) => u.places.map((p) => p.id)));
  const outDays = []; const outBases = []; let dayNo = 1;
  ordered.forEach((b, bi) => {
    const cids = [...new Set(b.units.map((u) => u.cluster))];
    const homeUrban = new Set(cids.filter((c) => L.clusters.get(c).area === 'urban'));
    for (const l of L.hotels.get(b.hotelId).clusters ?? []) if (l.role === 'home' && L.clusters.get(l.cluster_id).area === 'urban') homeUrban.add(l.cluster_id);
    const fill = (brief.culture_mix !== 'anime_only' || brief.nights > fullDays) ? fillerUnits(L, brief, [...homeUrban], budget, usedPlaces) : [];
    const hotel = L.hotels.get(b.hotelId);
    const startDay = dayNo;
    for (let n = 0; n < plannedNights[bi]; n++) {
      const first = n === 0, isTransfer = first && bi > 0, isArrival = dayNo === 1;
      let unit = b.units[n];
      let theme = 'anime';
      if (!unit) { unit = fill.shift(); theme = 'culture'; }
      if (unit) unit.places.forEach((p) => usedPlaces.add(p.id));
      let items = unit ? unit.places.map((p) => p.id) : [];
      const light = isArrival || isTransfer;
      if (light && unit) { // trim to the light budget
        let m = 0; items = []; for (const p of unit.places) { if (items.length && m + (p.visit_minutes || 60) > LIGHT_BUDGET) break; items.push(p.id); m += p.visit_minutes || 60; }
      }
      const tr = unit ? dayTransport(L, b.hotelId, unit) : null;
      const w = [];
      if (tr?.mode === 'car_taxi') w.push(brief.transport === 'rent_car' ? 'Rental car day: check parking at each stop.' : 'Needs a car or taxi. Consider a rental car or a taxi/tour for this day.');
      if (isTransfer) { const pb = ordered[bi - 1]; const a = pos(pb), c = pos(b); const d = km(a, c); const mins = railMinutes(d * 1.25); w.push(`Moving to a new stay: about ${(mins / 60).toFixed(1)} h by train (approximate, check Navitime). Check out in the morning.`); if (mins > 300) w.push('This move is over 5 hours. Consider a flight or an extra night.'); }
      outDays.push({ n: dayNo, base: bi, theme: unit ? theme : 'free', cluster: unit?.cluster ?? null, area: unit ? L.clusters.get(unit.cluster).name : 'Free day', items, transport: tr, light, warnings: w, hotel_id: b.hotelId });
      dayNo++;
    }
    outBases.push({ index: bi, hotel_id: b.hotelId, options: b.options, nights: plannedNights[bi], first_day: startDay, last_day: dayNo - 1, area: L.clusters.get(b.units[0].cluster).name.split(' - ')[0] });
  });
  // final departure day
  outDays.push({ n: dayNo, base: ordered.length - 1, theme: 'departure', cluster: null, area: 'Departure day', items: [], transport: null, light: true, warnings: ['Check out and head to the airport. Keep this day free.'], hotel_id: ordered[ordered.length - 1].hotelId });

  // 5) spare-day message (design 2.1)
  const animeDays = outDays.filter((d) => d.theme === 'anime').length;
  const label = { max_anime: 'Most anime', balanced: 'Balanced', easy: 'Easy pace' }[variant];
  return {
    ok: true, variant, label, seed, brief, nights, full_anime_days: fullDays, anime_days: animeDays,
    summary: `${outBases.map((b) => b.area).join(' → ')} · ${nights} nights · ${animeDays} anime days`,
    spare_note: fullDays < Math.round(nights * (1 - (MIX_SHARE[brief.culture_mix] ?? 0))) ? `Your chosen anime fill about ${fullDays} days; the other days are culture, free time or buffer.` : null,
    bases: outBases, days: outDays, relaxed: [...new Set(relaxed)], warnings: [...new Set(warnings)],
  };
}

export function buildSketches(index, brief, seed = 1, lookup) {
  const L = lookup ?? buildLookup(index);
  return ['balanced', 'max_anime', 'easy'].map((v, i) => buildPlan(index, brief, v, seed + i, L)).filter((p) => p.ok);
}

/** Check a plan: every id exists, every normal day within budget +15%, bases >= 2 nights. Returns a list of errors. */
export function validatePlan(index, plan, lookup) {
  const L = lookup ?? buildLookup(index); const errs = [];
  const budget = PACE_BUDGET[plan.variant === 'easy' ? 'relaxed' : plan.variant === 'max_anime' ? 'packed' : plan.brief.pace] ?? 360;
  for (const b of plan.bases) { if (b.nights < 2) errs.push(`base ${b.index} has ${b.nights} night`); for (const id of [b.hotel_id, ...b.options]) if (!L.hotels.has(id)) errs.push(`unknown hotel ${id}`); }
  for (const d of plan.days) {
    let m = 0; for (const id of d.items) { const p = L.places.get(id); if (!p) errs.push(`unknown place ${id}`); else m += p.visit_minutes || 60; }
    if (!d.light && m > budget * 1.15 + 1) errs.push(`day ${d.n} over budget (${m} min)`);
    if (d.transport && d.transport.rides > 3) errs.push(`day ${d.n} over 3 rides`);
  }
  return errs;
}

/** Offline "notes": text from the data bank only (no LLM). */
export function templateNote(index, placeId, lookup) { const p = (lookup ?? buildLookup(index)).places.get(placeId); return p?.how_to_get_there ?? ''; }

export function mapsLink(p) { return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name_en} ${p.city ?? ''}`.trim())}&center=${p.lat},${p.lng}`; }
