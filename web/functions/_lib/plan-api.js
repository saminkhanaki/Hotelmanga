// Planner v2 routes: thin JSON wrappers around the pure engine in /planner (no LLM, no keys, no stored state).
// POST /api/plan/sketches, /api/plan/skeleton, /api/plan/validate, /api/flights/lock, /api/flights/shortlist,
// /api/stays/allocate, /api/stays/propose, /api/stays/alternatives, /api/credits/estimate
import * as P from '../../../planner/src/index.ts';

const MAX_BODY = 300000;
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
const bad = (message) => json({ error: 'bad_request', message }, 400);

let cache = null;
async function load(env, url) {
  if (cache) return cache;
  const get = async (p) => {
    const res = env && env.ASSETS ? await env.ASSETS.fetch(new URL(p, url)) : await fetch(new URL(p, url));
    if (!res.ok) throw new Error(`data file ${p} not available (${res.status})`);
    return res.json();
  };
  const [idx, matrix] = await Promise.all([get('/data/index.json'), get('/data/travel-matrix.json')]);
  cache = { idx, matrix };
  return cache;
}

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const WINDOW_KEYS = ['arrive_at', 'depart_at', 'nights'];
const okWindow = (w) => isObj(w) && WINDOW_KEYS.every((k) => k in w) && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(w.arrive_at) && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(w.depart_at) && Number.isInteger(w.nights) && w.nights >= 1 && w.nights <= 30;
const okBrief = (b) => isObj(b) && Array.isArray(b.anime_ids) && isObj(b.travellers) && Array.isArray(b.travellers.child_ages) && isObj(b.dates);
const cleanSeed = (s) => String(s ?? '').slice(0, 64);

export const PLAN_ROUTES = ['plan/sketches', 'plan/skeleton', 'plan/validate', 'flights/lock', 'flights/shortlist', 'stays/allocate', 'stays/propose', 'stays/alternatives', 'credits/estimate'];

export async function handlePlan(route, request, env) {
  if (request.method !== 'POST') return json({ error: 'use_post' }, 405);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: 'too_large' }, 413);
  let b; try { b = JSON.parse(raw || '{}'); } catch { return json({ error: 'bad_json' }, 400); }
  if (!isObj(b)) return bad('body must be an object');
  try {
    switch (route) {
      case 'flights/lock': {
        if (isObj(b.offer)) return json({ window: P.lockTrip(b.offer) });
        if (isObj(b.typed)) return json({ window: P.lockTrip(b.typed) });
        return bad('send offer or typed');
      }
      case 'flights/shortlist': {
        if (!Array.isArray(b.offers)) return bad('offers must be a list');
        const offers = isObj(b.brief) && okBrief(b.brief) ? P.acceptable(b.offers, b.brief) : b.offers;
        return json({ offers: P.shortlist(offers) });
      }
      case 'credits/estimate': {
        if (!Array.isArray(b.lines) || b.lines.length > 20) return bad('lines must be a short list');
        const today = new Date().toISOString().slice(0, 10);
        // TODO(accounts, 4-m7): read the real ledger of the signed-in or guest account. Until then: a fresh daily balance.
        const ledger = P.newLedger('anon', 'guest', today, new Date().toISOString());
        const lines = b.lines.map((l) => ({ op: String(l.op), units: Number(l.units) }));
        if (lines.some((l) => !(l.units >= 0 && l.units <= 1000))) return bad('units out of range');
        try { lines.forEach((l) => P.creditsFor(l.op, 1)); } catch { return bad('unknown operation'); }
        const est = P.estimate(ledger, lines);
        return json({ estimate: est, needs_confirmation: P.needsConfirmation(est) });
      }
      case 'stays/allocate': {
        if (!Array.isArray(b.bases) || !Array.isArray(b.categories)) return bad('send bases and categories');
        return json({ stay_plan: P.allocateStays(b.bases, b.categories, Array.isArray(b.hints) ? b.hints : []) });
      }
    }
    // routes that need the data files
    const { idx, matrix } = await load(env, request.url);
    if (!okBrief(b.brief)) return bad('brief missing or malformed');
    switch (route) {
      case 'plan/sketches': {
        if (!okWindow(b.window)) return bad('window missing or malformed');
        return json({ sketches: P.buildSketches(idx, matrix, b.brief, b.window, cleanSeed(b.seed)) });
      }
      case 'plan/skeleton': {
        if (!okWindow(b.window)) return bad('window missing or malformed');
        const seed = cleanSeed(b.seed);
        const sk = P.buildSketches(idx, matrix, b.brief, b.window, seed).find((s) => s.sketch_id === b.sketch_id);
        if (!sk) return bad('sketch_id must be A, B or C');
        const edits = isObj(b.edits) && Array.isArray(b.edits.remove_place_ids) ? { remove_place_ids: b.edits.remove_place_ids.slice(0, 200).map(String) } : undefined;
        const skeleton = P.buildSkeleton(idx, matrix, b.brief, b.window, sk, { seed, created: new Date().toISOString().slice(0, 10), edits });
        return json({ skeleton, problems: P.validateSkeleton(skeleton, idx, b.brief), notes: P.templateNotes(skeleton, idx) });
      }
      case 'plan/validate': {
        if (!isObj(b.skeleton)) return bad('skeleton missing');
        return json({ problems: P.validateSkeleton(b.skeleton, idx, b.brief) });
      }
      case 'stays/propose':
      case 'stays/alternatives': {
        if (!isObj(b.skeleton) || !Array.isArray(b.skeleton.bases) || !isObj(b.stay)) return bad('send skeleton and stay');
        const base = b.skeleton.bases.find((x) => x.base_id === b.stay.base_id);
        if (!base) return bad('stay does not belong to a base of the skeleton');
        const cands = P.candidatesFor(b.stay, base.cluster_ids, idx.hotels, b.brief);
        if (route === 'stays/propose') return json({ choice: P.proposeHotel(b.stay, cands, base.city_key) }); // one card, no list, no count
        const seen = Array.isArray(b.seen) ? b.seen.map(String) : [];
        if (b.mode === 'manual') return json({ choice: P.nextAlternative(b.stay, cands, seen, base.city_key) });
        return json({ choices: P.alternatives(b.stay, cands, seen) }); // planner mode: every other valid hotel, no count field
      }
    }
  } catch (e) {
    console.log('[plan] ' + route + ' crashed:', e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e);
    return json({ error: 'server_error', message: String((e && e.message) || e).slice(0, 160) }, 500);
  }
  return json({ error: 'not_found' }, 404);
}
