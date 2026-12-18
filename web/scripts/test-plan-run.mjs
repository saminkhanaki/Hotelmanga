// Tests for the planner-page routes plan/prepare, plan/build, plan/edit with a fake model and a fake Agoda answer: no network, no key.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { handlePlan } from '../functions/_lib/plan-api.js';
import { checkedNightlyJpy } from '../functions/_lib/plan-run.js';

const root = new URL('../../', import.meta.url);
const env = { AGODA_API_KEY: 'fake', ASSETS: { fetch: async (u) => { const p = new URL(u).pathname.replace(/^\/data\//, ''); return new Response(readFileSync(new URL(`data/${p}`, root))); } } };
const brief = { ...JSON.parse(readFileSync(new URL('packages/contract/fixtures/briefs/01-two-adults-tokyo.json', root), 'utf8')), anime_ids: ['love-live-sunshine'], culture_mix: 'equal', nightly_cap_jpy: 30000, stay_styles: ['general'] };
const window = { arrive_at: '2027-02-12T13:45', depart_at: '2027-02-26T23:30', arrival_airport: 'HND', departure_airport: 'HND', nights: 14, day1_mode: 'normal', last_day_mode: 'normal', assumed_time: false, short_stay: false };

// fake Agoda: every hotel id asked for is available at 14,000 yen
const realFetch = globalThis.fetch; let agodaCalls = 0;
globalThis.fetch = async (url, init) => {
  if (!String(url).includes('agoda.com')) return realFetch(url, init);
  agodaCalls++;
  const ids = JSON.parse(init.body).criteria.hotelId ?? [];
  return new Response(JSON.stringify({ results: ids.map((id) => ({ hotelId: id, hotelName: 'x', dailyRate: 14000, currency: 'JPY', landingURL: 'https://example.invalid/x' })) }));
};
const post = async (route, body, deps) => { const r = await handlePlan(route, new Request(`https://x.test/api/${route}`, { method: 'POST', body: JSON.stringify(body) }), env, deps); return { status: r.status, body: await r.json() }; };

// the fake writer: reads the pack out of the request and writes one day per date from ids that are in it
const date = (i) => new Date(Date.parse('2027-02-12T00:00:00Z') + i * 86400000).toISOString().slice(0, 10);
const part = (t, p = []) => ({ text: t, place_ids: p, venue_ids: [], event_ids: [], link_slots: [] });
const calls = [];
const call = async (_env, args) => {
  calls.push(args.tool.name);
  const sent = JSON.parse(args.user);
  if (args.tool.name === 'submit_plan') {
    const pack = sent.pack; const region = pack.regions.find((r) => r.places.length) ?? pack.regions[0];
    const hotel = Object.values(region.hotels).flat()[0] ?? null;
    const days = Array.from({ length: 15 }, (_, i) => ({ day: i + 1, date: date(i), region_id: region.id, theme: `Day ${i + 1}`, morning: part('A calm morning.', region.places.slice(i % 3, i % 3 + 1).map((p) => p.id)), afternoon: part('A relaxed afternoon.', region.places.slice((i + 1) % 3, (i + 1) % 3 + 1).map((p) => p.id)), evening: part('Dinner near the hotel.') }));
    return { input: { overview: 'Fifteen calm days.', notes: [], bases: [{ region_id: region.id, nights: 14, style: 'general', hotel_id: hotel?.id ?? null, focus: 'all' }], days, getting_around: [], booking_checklist: hotel ? [{ slot: `hotel:${hotel.id}`, text: 'Book the hotel.' }] : [], anime_share_percent: 50 }, usage: { in: 100, out: 50 }, model: 'fake' };
  }
  if (args.tool.name === 'submit_fix') return { input: { days: sent.faulty_days.map((d) => ({ ...d, theme: 'Lighter day', morning: part('A slow start.'), afternoon: part('An easy walk.'), evening: part('Rest.') })) }, usage: { in: 50, out: 30 }, model: 'fake' };
  if (args.tool.name === 'classify_edit') return { input: sent.request.includes('night') ? { scope: 'relayout', kind: 'change_hotel', from_day: 8, summary: 'more nights' } : { scope: 'one_day', kind: 'rewrite_day', day: 5, summary: 'lighter' }, usage: { in: 10, out: 5 }, model: 'fake' };
  throw new Error('unexpected tool ' + args.tool.name);
};

// prepare: live prices are asked for and used; no model call
let r = await post('plan/prepare', { brief, window });
assert.equal(r.status, 200); assert.ok(agodaCalls > 0); assert.ok(r.body.live.priced > 0, 'hotels with live prices'); assert.ok(r.body.regions.some((x) => x.hotels > 0));
assert.ok(Array.isArray(r.body.gaps)); assert.equal(r.body.days, 15); assert.equal(calls.length, 0);
// bad input
assert.equal((await post('plan/prepare', { brief })).status, 400);
assert.equal((await post('plan/build', { brief, window: { ...window, arrival_airport: 'x' } })).status, 400);
// without a writer key the build says so, and nothing is spent
assert.equal((await post('plan/build', { brief, window })).status, 503);

// build: plan, notes, links, names; every hotel link is built by the server from the bank
r = await post('plan/build', { brief, window }, { call });
assert.equal(r.status, 200); assert.equal(r.body.plan.days.length, 15); assert.ok(r.body.notes && Array.isArray(r.body.notes.notes));
assert.ok(Object.keys(r.body.names.places).length > 0 && Object.keys(r.body.names.regions).length > 0);
assert.ok(!/<script|javascript:/i.test(JSON.stringify(r.body.links)));
const planA = r.body.plan;
assert.deepEqual(r.body.web, []); assert.equal(r.body.web_search, null);

// web search needs a recorded yes: "told" or "warned" or "declined" never reaches the search tool
const gapConsent = (stage) => ({ gaps: [{ kind: 'anime', id: 'made-up', name: 'Made Up' }], stage });
const brief2 = { ...brief, anime_ids: ['love-live-sunshine', 'made-up'] };
r = await post('plan/prepare', { brief: brief2, window }); assert.ok(r.body.gaps.some((g) => g.id === 'made-up'));
for (const stage of ['told', 'warned', 'declined']) { calls.length = 0; r = await post('plan/build', { brief: brief2, window, consent: gapConsent(stage) }, { call }); assert.equal(r.status, 200); assert.ok(!calls.includes('submit_web_places'), `no search at stage ${stage}`); }
assert.equal((await post('plan/build', { brief: brief2, window, consent: { stage: 'granted', gaps: 'x' } }, { call })).status, 200); // malformed consent counts as no consent

// edit: classify gives the estimate first; one-day edit leaves every other day byte-identical
r = await post('plan/edit', { step: 'classify', plan: planA, text: 'make day 5 lighter', ledger: { balance_daily: 150, balance_packs: 0 } }, { call });
assert.equal(r.body.classification.scope, 'one_day'); assert.equal(r.body.classification.day, 5); assert.ok(r.body.estimate.credits > 0); assert.equal(r.body.needs_confirmation, false);
const cls = r.body.classification;
r = await post('plan/edit', { step: 'apply', plan: planA, text: 'make day 5 lighter', classification: cls, brief, window }, { call });
assert.equal(r.status, 200); assert.equal(r.body.applied, true); assert.equal(r.body.plan.days[4].theme, 'Lighter day');
for (let i = 0; i < 15; i++) if (i !== 4) assert.equal(JSON.stringify(r.body.plan.days[i]), JSON.stringify(planA.days[i]), `day ${i + 1} unchanged`);

// re-layout: always needs the traveller to confirm; running it without the approved number fails and changes nothing
r = await post('plan/edit', { step: 'classify', plan: planA, text: 'one more night in Numazu', ledger: { balance_daily: 150, balance_packs: 0 } }, { call });
assert.equal(r.body.classification.scope, 'relayout'); assert.equal(r.body.needs_confirmation, true); const est = r.body.estimate.credits; assert.ok(est > 0);
const relayout = { step: 'apply', plan: planA, text: 'one more night in Numazu', classification: r.body.classification, brief, window, ledger: { balance_daily: 150, balance_packs: 0 } };
r = await post('plan/edit', relayout, { call }); assert.equal(r.status, 409);
r = await post('plan/edit', { ...relayout, approved_credits: est + 1 }, { call }); assert.equal(r.status, 409);
r = await post('plan/edit', { ...relayout, approved_credits: est }, { call }); assert.equal(r.status, 200); assert.equal(r.body.applied, true); assert.equal(r.body.credits, est);
for (let i = 0; i < 7; i++) assert.equal(JSON.stringify(r.body.plan.days[i]), JSON.stringify(planA.days[i]), 'days before the change stay');
// a plan that is not a plan, or no text, is refused
assert.equal((await post('plan/edit', { step: 'classify', plan: { days: [] }, text: 'x' }, { call })).status, 400);
assert.equal((await post('plan/edit', { step: 'classify', plan: planA, text: '' }, { call })).status, 400);

globalThis.fetch = realFetch;
console.log('plan routes: all checks passed');

// live price sanity: suspicious rates are kept but flagged unverified; only unusable ones are dropped
const ck = (r, st) => checkedNightlyJpy(r, st);
assert.deepEqual(ck({ per_night: 2573, currency: 'JPY' }), { jpy: 2573, unverified: true });
assert.deepEqual(ck({ per_night: 4909, currency: 'JPY' }), { jpy: 4909, unverified: true });
assert.deepEqual(ck({ per_night: 14000.4, currency: 'JPY' }), { jpy: 14000, unverified: false });
assert.deepEqual(ck({ per_night: 90, currency: 'USD' }), { jpy: 13500, unverified: false });
assert.equal(ck({ per_night: 90, currency: 'EUR' }), null);
assert.equal(ck({ per_night: 0, currency: 'JPY' }), null);
assert.equal(ck({ per_night: 7000, currency: 'JPY' }, { nightly_usd_min: 200 }).unverified, true);
assert.equal(ck({ per_night: 7000, currency: 'JPY' }, { nightly_usd_min: 50 }).unverified, false);
console.log('plan-run price sanity ok');
