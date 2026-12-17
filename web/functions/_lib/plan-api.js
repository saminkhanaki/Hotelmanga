// Planner v2 routes: thin JSON wrappers around the pure engine in /planner (no LLM, no keys, no stored state).
// POST /api/plan/sketches, /api/plan/skeleton, /api/plan/validate, /api/flights/lock, /api/flights/shortlist,
// /api/stays/allocate, /api/stays/propose, /api/stays/alternatives, /api/credits/estimate
import * as P from '../../../planner/src/index.ts';
import { providerFor, enabled, PROVIDERS } from './registry.js';
import { ProviderError, turnstileOk } from './util.js';
import { callTool, llmEnabled } from './llm.js';
import { priceHotels, windowFromLiveOffer } from './live-pack.js';
import { buildPlan } from './plan-build.js';
import { classifyEdit, editOneDay, estimateRelayout, applyRelayout, undoLastEdit } from './plan-edit.js';
import { searchWebForGaps } from './web-search.js';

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
  idx.hotels = idx.hotels.filter((h) => h.planner_eligible !== false); // hidden from the planner only
  cache = { idx, matrix };
  return cache;
}

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const WINDOW_KEYS = ['arrive_at', 'depart_at', 'nights'];
const okWindow = (w) => isObj(w) && WINDOW_KEYS.every((k) => k in w) && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(w.arrive_at) && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(w.depart_at) && Number.isInteger(w.nights) && w.nights >= 1 && w.nights <= 30;
const okBrief = (b) => isObj(b) && Array.isArray(b.anime_ids) && isObj(b.travellers) && Array.isArray(b.travellers.child_ages) && isObj(b.dates);
const cleanSeed = (s) => String(s ?? '').slice(0, 64);

const URLISH = /https?:|www\.|\.com\b|\.jp\b|@|\bwa\.me\b/i;
/** The writer's text is dropped (template used instead) when it has a link, a price or the wrong length. */
function safeText(t) {
  if (typeof t !== 'string' || t.length < 10 || t.length > 420) return false;
  if (URLISH.test(t) || /[¥$€£]\s?\d|\d\s?(yen|usd|dollars)\b/i.test(t)) return false;
  return true;
}

async function writeDays(env, facts) {
  const schema = { type: 'object', properties: { days: { type: 'array', items: { type: 'object', properties: { day: { type: 'integer' }, text: { type: 'string', description: 'max 280 characters, plain text' } }, required: ['day', 'text'] } } }, required: ['days'] };
  const system = 'You write short, friendly day intros (max 2 sentences, plain English) for an anime-trip plan to Japan. Use ONLY the place names listed for that day. Never add other places, hotels, restaurants, prices, opening hours, times or links. If a day has no visits, say it is a light day for rest, food and wandering near the hotel. Arrival and departure days are light. Call submit_days.';
  try {
    const { input } = await callTool(env, { role: 'write', system, tool: { name: 'submit_days', description: 'One short friendly intro per day.', schema }, user: JSON.stringify(facts), maxTokens: 2500, timeoutMs: 45000 });
    return Object.fromEntries((input?.days ?? []).filter((d) => Number.isInteger(d.day)).map((d) => [d.day, d.text]));
  } catch (e) { console.log('[plan/write] writer failed:', String(e.message || e).slice(0, 120)); return {}; }
}

export const PLAN_ROUTES = ['flights/offers', 'plan/write', 'plan/sketches', 'plan/skeleton', 'plan/validate', 'flights/lock', 'flights/shortlist', 'stays/allocate', 'stays/propose', 'stays/alternatives', 'credits/estimate', 'plan/build', 'plan/edit', 'plan/relayout', 'plan/undo', 'plan/search'];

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
      case 'flights/offers': {
        // Cached fares from Travelpayouts for the dates the visitor typed, shifted 0-3 days, HND and NRT. Switches on with TRAVELPAYOUTS_TOKEN.
        const prov = providerFor(env, 'flights');
        if (!prov) return json({ available: false, offers: [], reason: 'not_configured' });
        const origin = String(b.origin || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
        if (origin.length !== 3 || !okBrief(b.brief)) return bad('send origin (3 letters) and brief');
        const queries = P.searchWindow(b.brief, b.region === 'kansai' ? 'kansai' : 'kanto').slice(0, 24);
        if (!queries.length) return json({ available: true, offers: [], reason: 'no_dates' });
        const pairs = queries.map((q) => ({ depart: q.out_date, return: q.ret_date, destination: q.airport }));
        const adults = Math.max(1, (b.brief.travellers.men || 0) + (b.brief.travellers.women || 0));
        let res;
        try { res = await prov.run(env, { origin, pairs, adults, currency: 'jpy' }); } catch (e) { if (e instanceof ProviderError) return json({ available: true, offers: [], reason: 'provider_error' }); throw e; }
        const noon = P.CONSTANTS.assumed_flight_time;
        const offers = res.offers.filter((o) => o.price != null).map((o) => {
          const nights = Math.round((Date.parse(o.return) - Date.parse(o.depart)) / 86400000);
          const id = `${origin}-${o.destination}-${o.depart}-${o.return}`;
          const leg = (from, to, d) => ({ from, to, depart_local: `${d}T${noon}`, arrive_local: `${d}T${noon}`, assumed_time: true, duration_min: o.duration_min ?? null, stops: o.transfers ?? null, carrier: o.airline ?? null });
          return { offer_id: id, outbound: leg(origin, o.destination, o.depart), inbound: leg(o.destination, origin, o.return), price: { amount: Math.round(o.price), currency: 'JPY', approx: true }, price_kind: 'cached_approx', rank_tags: [], total_minutes: o.duration_min ? o.duration_min * 2 : null, nights, provider_ref: `tp:${id}`, link: o.link };
        });
        const ok = P.acceptable(offers, b.brief);
        const picks = P.shortlist(ok).map((o) => ({ ...o, link: offers.find((x) => x.offer_id === o.offer_id)?.link }));
        return json({ available: true, offers: picks, note: res.notes?.[0] ?? null });
      }
      case 'plan/write': {
        // Short day intros from the plan's own facts. Switches on with the language-model key; otherwise (or when the answer is unsafe) the template notes are returned.
        if (!isObj(b.skeleton) || !Array.isArray(b.skeleton.days)) return bad('skeleton missing');
        const { idx } = await load(env, request.url);
        const template = P.templateNotes(b.skeleton, idx);
        const prov = PROVIDERS.find((p) => p.kind === 'llm_chat');
        if (!prov || !enabled(env, prov)) return json({ notes: template, source: 'template' });
        if (!(await turnstileOk(env, b.turnstile, request.headers.get('cf-connecting-ip')))) return json({ error: 'turnstile_failed' }, 403);
        const places = new Map(idx.locations.map((p) => [p.id, p.name_en]));
        const facts = b.skeleton.days.slice(0, 32).map((d) => ({ day: d.day, kind: d.kind, date: d.date, visits: d.items.filter((i) => i.kind === 'place').map((i) => places.get(i.place_id)).filter(Boolean), event: d.items.filter((i) => i.kind === 'event').length > 0 }));
        const notes = await writeDays(env, facts);
        const out = { ...template }; let used = 0;
        for (const [day, text] of Object.entries(notes)) if (out[day] !== undefined && safeText(text)) { out[day] = text; used++; }
        return json({ notes: out, source: used ? 'ai' : 'template' });
      }
      case 'plan/build': case 'plan/edit': case 'plan/relayout': case 'plan/undo': case 'plan/search': return await handleWriter(route, b, request, env);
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

// ---- Writer routes (4-m17..m22): live prices and live flight go into the data pack, Haiku/Sonnet writes, the code inspects.
// Every call here costs money, so each one needs the language-model key and passes Turnstile. The client keeps the plan, the pack and the edit history (no server state yet).
// TODO(accounts, 4-m7): the credit ledger is a fresh anonymous daily balance until real accounts exist.
const okPlan = (p) => isObj(p) && Array.isArray(p.days) && Array.isArray(p.bases);
const okPack = (p) => isObj(p) && Array.isArray(p.regions) && isObj(p.trip);

async function packFor(env, idx, matrix, brief, b) {
  const window = isObj(b.flight_offer) ? windowFromLiveOffer(b.flight_offer, isObj(b.window) ? b.window : {}) : b.window;
  if (!okWindow(window)) return { error: 'send window (from flights/lock) or flight_offer (from flights-live)' };
  const { live, stats } = await priceHotels(env, idx, matrix, brief, window);
  return { pack: P.buildDataPack({ idx, matrix, brief, window, live }), window, stats };
}

async function handleWriter(route, b, request, env) {
  if (!llmEnabled(env)) return json({ error: 'not_configured', hint: 'The plan writer needs the language-model key.' }, 503);
  if (!(await turnstileOk(env, b.turnstile, request.headers.get('cf-connecting-ip')))) return json({ error: 'turnstile_failed' }, 403);
  const { idx, matrix } = await load(env, request.url);
  const logger = (...a) => console.log(...a);
  const ledger = () => P.newLedger('anon', 'guest', new Date().toISOString().slice(0, 10), new Date().toISOString());
  switch (route) {
    case 'plan/build': {
      if (!okBrief(b.brief)) return bad('brief missing or malformed');
      const r = await packFor(env, idx, matrix, b.brief, b);
      if (r.error) return bad(r.error);
      const out = await buildPlan(env, r.pack, { bank: idx });
      return json({ plan: out.plan, pack: r.pack, window: r.window, notes: out.notes, links: out.links, rounds: out.rounds, errors: out.errors, usage: out.usage, model: out.model, prices: r.stats });
    }
    case 'plan/edit': {
      if (!okPlan(b.plan) || !okPack(b.pack) || typeof b.text !== 'string' || !b.text.trim()) return bad('send plan, pack and text');
      const history = Array.isArray(b.history) ? b.history.slice(-10) : [];
      const c = await classifyEdit(env, b.text, b.plan);
      if (c.scope === 'one_day' && c.day) {
        const r = await editOneDay(env, b.plan, b.pack, { day: c.day, text: b.text }, { history, ledger: ledger(), logger });
        return json({ classification: c, plan: r.plan, edit: r.edit, history: r.history, usage: r.usage });
      }
      if (c.scope === 'relayout' && c.from_day) return json({ classification: c, relayout: estimateRelayout(ledger(), b.plan, { fromDay: c.from_day, kind: c.kind }) });
      return json({ classification: c, question: 'Please say which day or hotel you want to change.' });
    }
    case 'plan/relayout': {
      // the traveller saw the credit estimate (plan/edit) and approved it; brief/window carry the change (new hotel choice, dates)
      if (!okPlan(b.plan) || !okBrief(b.brief) || !Number.isInteger(b.from_day) || typeof b.text !== 'string') return bad('send plan, brief, window, from_day, text, approved_credits');
      const r = await packFor(env, idx, matrix, b.brief, b);
      if (r.error) return bad(r.error);
      try {
        const out = await applyRelayout(env, b.plan, r.pack, { fromDay: b.from_day, kind: b.kind === 'change_dates' ? 'change_dates' : 'change_hotel', text: b.text, ledger: ledger(), approvedCredits: Number(b.approved_credits) }, { history: Array.isArray(b.history) ? b.history.slice(-10) : [], logger });
        return json({ plan: out.plan, pack: r.pack, edit: out.edit, history: out.history, usage: out.usage });
      } catch (e) { return json({ error: 'relayout_refused', message: String(e.message || e).slice(0, 160) }, 409); }
    }
    case 'plan/undo': {
      const r = Array.isArray(b.history) ? undoLastEdit(b.history) : null;
      return r ? json(r) : bad('nothing to undo');
    }
    case 'plan/search': {
      if (!okPack(b.pack) || !isObj(b.consent)) return bad('send pack and consent');
      try { const r = await searchWebForGaps(env, b.pack, b.consent, { logger }); return json({ pack: r.pack, found: r.found, usage: r.usage, label: r.label }); }
      catch (e) { return json({ error: 'search_refused', message: String(e.message || e).slice(0, 160) }, 403); }
    }
  }
  return json({ error: 'not_found' }, 404);
}
