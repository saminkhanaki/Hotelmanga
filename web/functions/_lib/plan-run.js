// Plan routes for the planner page (Part 4, planner page wiring of m15 to m22):
//   plan/prepare  live Agoda prices -> data pack -> which chosen anime the bank cannot cover (no model call, no credits)
//   plan/build    pack (+ web search only after a recorded yes) -> Haiku writer -> inspector loop -> notes and links
//   plan/edit     classify a typed change, then one-day edit or re-layout (re-layout only with the approved credit estimate)
// The page sends the brief and the locked window; the server rebuilds the pack every time, so nothing the page sends is trusted as a fact.
import { buildDataPack, candidateHotelIds, packTokens, findGaps, canSearch, extendPackWithWeb, webLabels, renderLinks, renderNotes, inspect, newLedger, estimate, needsConfirmation, WEB_LABEL } from '../../../planner/src/index.ts';
import { providerFor, enabled, PROVIDERS } from './registry.js';
import { turnstileOk } from './util.js';
import { buildPlan } from './plan-build.js';
import { searchWebForGaps } from './web-search.js';
import { classifyEdit, editOneDay, estimateRelayout, applyRelayout } from './plan-edit.js';

const JPY_PER_USD = 150; // only used if the price API answers in dollars although yen was asked for; the pack says prices are approximate
const MIN_ROOM_JPY = 6000; // below this the rate is flagged as unverified (it may be per person or per bed, or it may be a real cheap room)
const MAX_ROOM_JPY = 600000;
/** The live rate as yen per night, and whether it looks suspicious. A rate that is under the floor, over the ceiling, or under a third of the
 *  hotel's own stored range is KEPT but flagged `unverified` (it may be right: the owner checks such cases). Only a rate with no usable
 *  number or currency returns null. */
export function checkedNightlyJpy(r, stored) {
  const raw = Number(r?.per_night);
  if (!(raw > 0)) return null;
  const jpy = r.currency === 'JPY' ? raw : r.currency === 'USD' ? raw * JPY_PER_USD : null;
  if (!jpy) return null;
  const lo = Number(stored?.nightly_usd_min);
  const unverified = jpy < MIN_ROOM_JPY || jpy > MAX_ROOM_JPY || (lo > 0 && jpy < (lo * JPY_PER_USD) / 3);
  return { jpy: Math.round(jpy), unverified };
}
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

export const writerOn = (env) => { const p = PROVIDERS.find((x) => x.kind === 'llm_chat'); return !!p && enabled(env, p); };

/** A consent state from the page. Only the four known shapes are accepted; anything else counts as "no consent". */
export function cleanConsent(c) {
  if (!isObj(c) || !Array.isArray(c.gaps) || !['told', 'warned', 'granted', 'declined'].includes(c.stage)) return null;
  const gaps = c.gaps.slice(0, 12).filter((g) => isObj(g) && ['anime', 'item'].includes(g.kind)).map((g) => ({ kind: g.kind, id: String(g.id).slice(0, 80), name: String(g.name).slice(0, 80) }));
  return { gaps, stage: c.stage, asked_at: typeof c.asked_at === 'string' ? c.asked_at.slice(0, 40) : undefined, answered_at: typeof c.answered_at === 'string' ? c.answered_at.slice(0, 40) : undefined };
}

/** Live nightly prices (JPY) for the best hotel candidates of every region. A hotel with no price is simply not offered (m15). */
export async function fetchLivePrices(env, idx, matrix, brief, window) {
  const prov = providerFor(env, 'hotel_price');
  if (!prov) return { live: null, asked: 0, priced: 0, note: 'not_configured' };
  const ids = candidateHotelIds(idx, matrix, brief, window, 6).slice(0, 48);
  const byId = new Map(idx.hotels.map((h) => [h.id, h]));
  const checkin = window.arrive_at.slice(0, 10);
  const nights = Math.max(1, Math.min(3, window.nights));
  const checkout = new Date(Date.parse(checkin + 'T00:00:00Z') + nights * 86400000).toISOString().slice(0, 10);
  const adults = Math.max(1, brief.travellers.men + brief.travellers.women);
  const live = {}; let priced = 0; let failed = 0; const unverified = [];
  for (let i = 0; i < ids.length; i += 12) {
    const batch = ids.slice(i, i + 12).map((id) => byId.get(id)).filter(Boolean).map((h) => ({ id: h.id, name: h.name_en, prefecture: h.prefecture, agoda_hotel_id: h.agoda_hotel_id || null }));
    try {
      const res = await prov.run(env, { hotels: batch, checkin, checkout, adults, children: brief.travellers.child_ages.length, currency: 'JPY' });
      for (const [id, r] of Object.entries(res.prices || {})) {
        if (!r || r.available === false || !(r.per_night > 0)) continue;
        const c = checkedNightlyJpy(r, byId.get(id));
        if (!c) continue;
        live[id] = c.jpy; priced++;
        if (c.unverified) { unverified.push({ id, name: byId.get(id)?.name_en ?? id, nightly_jpy: c.jpy }); }
      }
    } catch { failed++; }
  }
  return { live: priced ? live : null, asked: ids.length, priced, unverified, note: failed ? 'partial' : null };
}

async function packFor(env, idx, matrix, b) {
  const lp = await fetchLivePrices(env, idx, matrix, b.brief, b.window);
  const bank = { ...idx, hotels: idx.hotels };
  const pack = buildDataPack({ idx: bank, matrix, brief: b.brief, window: b.window, live: lp.live });
  return { pack, lp };
}

/** Names for every id the page may show, so the page needs no second lookup for web-found places. */
function namesOf(pack) {
  const places = {}; const hotels = {}; const events = {}; const regions = {}; const venues = {};
  for (const r of pack.regions) {
    regions[r.id] = r.hub_name;
    for (const p of r.places) places[p.id] = p.name;
    for (const hs of Object.values(r.hotels)) for (const h of hs) hotels[h.id] = h.name;
    for (const v of r.venues) venues[v.id] = v.name;
  }
  for (const e of pack.events) events[e.id] = e.name;
  return { places, hotels, events, regions, venues };
}
const webPlacesOf = (pack) => pack.regions.flatMap((r) => r.places.filter((p) => p.based_on_web_search).map((p) => ({ name: p.name, region_id: r.id, anime_id: p.anime_ids?.[0], why: 'found earlier', minutes: p.visit_minutes })));

function shapePlanReply(plan, pack, bank, env, extra = {}) {
  const ins = inspect(plan, pack);
  const links = renderLinks(plan, pack, bank, { carRentalUrl: env?.CAR_RENTAL_AFFILIATE_URL || null });
  return { plan, links, notes: renderNotes([...ins.warnings, ...links.warnings]), names: namesOf(pack), web: webLabels(plan, pack), web_label: WEB_LABEL, ...extra };
}

export async function prepare(b, { env, idx, matrix, json }) {
  const { pack, lp } = await packFor(env, idx, matrix, b);
  const gaps = findGaps(pack);
  return json({
    gaps, missing: pack.missing, live: { asked: lp.asked, priced: lp.priced, unverified_prices: lp.unverified, available: !!lp.live, note: lp.note },
    regions: pack.regions.map((r) => ({ id: r.id, name: r.hub_name, hotels: Object.values(r.hotels).reduce((n, x) => n + x.length, 0), places: r.places.length })),
    pack_tokens: packTokens(pack), writer: writerOn(env), days: b.window.nights + 1,
  });
}

export async function build(b, { env, idx, matrix, json, bad, request, deps = {} }) {
  if (!writerOn(env) && !deps.call) return json({ error: 'not_configured', hint: 'The plan writer has no key yet.' }, 503);
  if (!deps.call && !(await turnstileOk(env, b.turnstile, request.headers.get('cf-connecting-ip')))) return json({ error: 'turnstile_failed' }, 403);
  const consent = cleanConsent(b.consent);
  let { pack, lp } = await packFor(env, idx, matrix, b);
  let web = null; let found = [];
  const call = deps.call;
  if (consent && canSearch(consent) && consent.gaps.length) {
    try { web = await searchWebForGaps(env, pack, consent, call ? { call } : {}); pack = web.pack; found = webPlacesOf(pack); }
    catch (e) { console.log('[plan/build] web search failed:', String(e.message || e).slice(0, 120)); }
  }
  const bank = { hotels: idx.hotels };
  const r = await buildPlan(env, pack, { call, locale: b.brief.locale || 'en', bank });
  if (!r.plan) return json({ error: 'no_plan', errors: r.errors, usage: r.usage }, 502);
  return json({
    ...shapePlanReply(r.plan, pack, bank, env, { unverified_prices: lp.unverified, rounds: r.rounds, errors: r.errors, usage: r.usage, model: r.model, web_places: found,
      web_search: web ? { uses: web.log.uses, found: web.found, credits: web.log.credits } : null, left_out: consent && consent.stage === 'declined' ? consent.gaps : [] }),
  });
}

const okPlan = (p) => isObj(p) && p.schema === 'plan/1' && Array.isArray(p.days) && p.days.length >= 1 && p.days.length <= 40 && Array.isArray(p.bases) && JSON.stringify(p).length < 200000;
const ledgerFrom = (l) => {
  const today = new Date().toISOString().slice(0, 10), now = new Date().toISOString();
  const x = newLedger('device', 'guest', today, now);
  // TODO(accounts, 4-m7): the real balance comes from the signed-in account. Until then the page sends its device balance.
  if (isObj(l)) { const n = (v) => (Number.isFinite(v) && v >= 0 && v < 100000 ? v : null); x.balance_daily = n(l.balance_daily) ?? x.balance_daily; x.balance_packs = n(l.balance_packs) ?? 0; }
  return x;
};

export async function edit(b, { env, idx, matrix, json, bad, request, deps = {} }) {
  if (!writerOn(env) && !deps.call) return json({ error: 'not_configured' }, 503);
  if (!okPlan(b.plan)) return bad('plan missing or malformed');
  if (typeof b.text !== 'string' || !b.text.trim()) return bad('text missing');
  const call = deps.call; const opts = call ? { call } : {};
  const ledger = ledgerFrom(b.ledger);
  if (b.step === 'classify') {
    if (!deps.call && !(await turnstileOk(env, b.turnstile, request.headers.get('cf-connecting-ip')))) return json({ error: 'turnstile_failed' }, 403);
    const c = await classifyEdit(env, b.text, b.plan, opts);
    if (c.scope === 'one_day') { const est = estimate(ledger, [{ op: 'day_edit', units: 1 }]); return json({ classification: c, estimate: est, needs_confirmation: needsConfirmation(est) }); }
    if (c.scope === 'relayout') { const r = estimateRelayout(ledger, b.plan, { fromDay: c.from_day, kind: c.kind }); return json({ classification: c, estimate: r.estimate, affected_days: r.affected_days, needs_confirmation: r.needs_confirmation }); }
    return json({ classification: c, estimate: null, needs_confirmation: false });
  }
  if (b.step !== 'apply') return bad('step must be classify or apply');
  if (!isObj(b.brief) || !isObj(b.window)) return bad('brief and window missing');
  if (!deps.call && !(await turnstileOk(env, b.turnstile, request.headers.get('cf-connecting-ip')))) return json({ error: 'turnstile_failed' }, 403);
  let { pack, lp } = await packFor(env, idx, matrix, b);
  const consent = cleanConsent(b.consent);
  if (consent && canSearch(consent) && Array.isArray(b.web_places)) { // places found earlier: re-added with the same URL-free checks
    const findings = b.web_places.slice(0, 8).filter((p) => isObj(p) && typeof p.name === 'string' && typeof p.region_id === 'string').map((p) => ({ name: p.name, region_id: p.region_id, anime_id: typeof p.anime_id === 'string' ? p.anime_id : undefined, why: 'found earlier', minutes: Number(p.minutes) || undefined }));
    pack = extendPackWithWeb(pack, findings);
  }
  const bank = { hotels: idx.hotels };
  const c = isObj(b.classification) ? b.classification : await classifyEdit(env, b.text, b.plan, opts);
  const now = new Date().toISOString();
  if (c.scope === 'one_day' && Number.isInteger(c.day)) {
    const r = await editOneDay(env, b.plan, pack, { day: c.day, text: b.text, now }, { ...opts, ledger: null });
    if (r.edit.status !== 'applied') return json({ applied: false, edit: r.edit, ...shapePlanReply(b.plan, pack, bank, env), usage: r.usage });
    return json({ applied: true, edit: r.edit, credits: estimate(ledger, [{ op: 'day_edit', units: 1 }]).credits, ...shapePlanReply(r.plan, pack, bank, env), usage: r.usage });
  }
  if (c.scope === 'relayout' && Number.isInteger(c.from_day)) {
    try {
      const r = await applyRelayout(env, b.plan, pack, { fromDay: c.from_day, kind: c.kind, text: b.text, ledger, approvedCredits: typeof b.approved_credits === 'number' ? b.approved_credits : null, now }, opts);
      if (r.edit.status !== 'applied') return json({ applied: false, edit: r.edit, ...shapePlanReply(b.plan, pack, bank, env), usage: r.usage });
      return json({ applied: true, edit: r.edit, credits: r.edit.credits, ...shapePlanReply(r.plan, pack, bank, env), usage: r.usage });
    } catch (e) { return json({ error: 'not_approved', message: String(e.message || e).slice(0, 160) }, 409); }
  }
  return json({ applied: false, edit: { status: 'unclear' } });
}
