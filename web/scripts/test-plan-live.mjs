// Tests for the planner page flow (web/src/planner/plan-live.js) against the real routes with a fake model and a fake Agoda answer: no browser, no network, no key.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { handlePlan } from '../functions/_lib/plan-api.js';
import { livePlan, startEdit, undo, briefFromState, windowFromState, planHtml } from '../src/planner/plan-live.js';
import { newLedger, estimate, needsConfirmation, chargeAll } from '../../planner/src/index.ts';

const root = new URL('../../', import.meta.url);
const env = { AGODA_API_KEY: 'fake', ANTHROPIC_API_KEY: 'fake', ASSETS: { fetch: async (u) => { const p = new URL(u).pathname.replace(/^\/data\//, ''); return new Response(readFileSync(new URL(`data/${p}`, root))); } } };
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
    const web = pack.regions.flatMap((r) => r.places).find((p) => p.based_on_web_search);
    const days = Array.from({ length: 15 }, (_, i) => ({ day: i + 1, date: date(i), region_id: region.id, theme: `Day ${i + 1}`, morning: part('A calm morning.', i === 1 && web ? [web.id] : region.places.slice(i % 3, i % 3 + 1).map((p) => p.id)), afternoon: part('A relaxed afternoon.', region.places.slice((i + 1) % 3, (i + 1) % 3 + 1).map((p) => p.id)), evening: part('Dinner near the hotel.') }));
    return { input: { overview: 'Fifteen calm days.', notes: [], bases: [{ region_id: region.id, nights: 14, style: 'general', hotel_id: hotel?.id ?? null, focus: 'all' }], days, getting_around: [], booking_checklist: hotel ? [{ slot: `hotel:${hotel.id}`, text: 'Book the hotel.' }] : [], anime_share_percent: 50 }, usage: { in: 100, out: 50 }, model: 'fake' };
  }
  if (args.tool.name === 'submit_fix') return { input: { days: sent.faulty_days.map((d) => ({ ...d, theme: 'Lighter day', morning: part('A slow start.'), afternoon: part('An easy walk.'), evening: part('Rest.') })) }, usage: { in: 50, out: 30 }, model: 'fake' };
  if (args.tool.name === 'classify_edit') return { input: sent.request.includes('night') ? { scope: 'relayout', kind: 'change_hotel', from_day: 8, summary: 'more nights' } : { scope: 'one_day', kind: 'rewrite_day', day: 5, summary: 'lighter' }, usage: { in: 10, out: 5 }, model: 'fake' };
  if (args.tool.name === 'submit_web_places') return { input: { places: [{ name: 'Made Up Cafe', region_id: sent.regions[0].id, anime_id: 'made-up', why: 'fan cafe', minutes: 60 }] }, usage: { in: 200, out: 40 }, searches: 1, model: 'fake' };
  throw new Error('unexpected tool ' + args.tool.name);
};


const data = JSON.parse(readFileSync(new URL('data/index.json', root), 'utf8'));
const DB = { A: data.anime.map((a) => [a.id, a.title_en.replace(/\s*\(.*?\)/, '').split(':')[0].trim(), 1]) };
const animeName = DB.A.find((a) => a[0] === 'love-live-sunshine')[1];
const UTC = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const S = { anime: [animeName], origin: 'London', start: UTC(2027, 2, 12), days: 14, arrH: 13.75, depH: 23.5, gin: 'Tokyo', gout: 'Tokyo', men: 1, women: 1, nCh: 0, pets: false, cabin: ['Economy'], mix: 'Equal mix', stay: ['Capsule / Cyberpunk'], maxNight: 200, tr: 'Mix, you decide', m: 'February 2027' };
const ctxBase = { S, DB, iataOf: (t) => (/^[A-Z]{3}$/.test(t) ? t : 'LON'), isoD: (d) => d.toISOString().slice(0, 10), addD: (d, n) => new Date(d.getTime() + n * 864e5), USD_PER: { JPY: 0.0067 } };

// 1. the answers become a valid brief and window for the routes
const b = briefFromState(S, ctxBase), w = windowFromState(S, ctxBase);
assert.deepEqual(b.anime_ids, ['love-live-sunshine']); assert.equal(b.culture_mix, 'equal'); assert.deepEqual(b.stay_styles, ['capsule-cyberpunk']); assert.equal(b.dates.start_date, '2027-02-12'); assert.equal(b.nightly_cap_jpy, 29900);
assert.equal(w.arrive_at, '2027-02-12T13:45'); assert.equal(w.depart_at, '2027-02-26T23:30'); assert.equal(w.nights, 14); assert.equal(w.arrival_airport, 'HND');
assert.equal(windowFromState({ ...S, arrH: null, depH: null }, ctxBase).assumed_time, true);

// 2. the full flow with scripted answers: prepare -> consent -> credit confirmation -> build -> show -> edit -> undo
let ledger = newLedger('device', 'guest', '2027-01-01', '2027-01-01T00:00:00Z');
const credits = {
  balance: () => ({ balance_daily: ledger.balance_daily, balance_packs: ledger.balance_packs }),
  estimate: (lines) => { const e = estimate(ledger, lines); return { estimate: e, needs_confirmation: needsConfirmation(e) }; },
  charge: (lines) => { ledger = chargeAll(ledger, lines, '2027-01-01T00:00:00Z', {}); return true; },
};
const api = { has: () => true, credits, post: async (route, body) => { const r = await handlePlan(route, new Request(`https://x.test/api/${route}`, { method: 'POST', body: JSON.stringify(body) }), env, { call }); const j = await r.json(); return r.ok ? j : { error: j.error, message: j.message }; } };
const said = []; const asked = []; let typed = null; let fellBack = 0; const answers = [];
const fakeEl = () => ({ remove() {}, isConnected: false, querySelectorAll: () => [], set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h; } });
globalThis.document = { createElement: fakeEl };
const log = { appendChild(n) { n.isConnected = true; } };
const mk = (script) => ({ ...ctxBase, api, log, el: fakeEl, print() {}, setOnText: (f) => { typed = f; }, fallback: () => { fellBack++; },
  bot: (h) => { said.push(h); return fakeEl(); }, chips: (list, { next }) => { asked.push(list); const pick = script.shift(); next([list.find((x) => x.startsWith(pick)) ?? list[0]]); } });

// a traveller who asks for an anime the bank does not have, says "search anyway", then "yes", then "write it"

DB.A.push(['made-up', 'Made Up Show', 0]); S.anime = [animeName, 'Made Up Show'];
const script = ['Search the web anyway', 'Yes, search the web', 'Yes, write'];
const ctx = mk(script);
await livePlan(ctx);
if (fellBack) console.log(said);
assert.equal(fellBack, 0, 'no fallback'); assert.equal(script.length, 0, 'every question was asked');
assert.ok(asked[0].includes('Leave it out'), 'told stage'); assert.ok(asked[1].includes('No, leave it out'), 'warned stage comes before the yes');
assert.ok(said.some((s) => /Live Agoda prices found/.test(s)), 'live prices announced');
assert.ok(said.some((s) => /costs about <b>\d+ credits?<\/b>/.test(s) && /web search/.test(s)), 'credit cost shown before the build');
assert.ok(calls.includes('submit_plan') && calls.includes('submit_web_places'), 'the web search ran after the yes');
const html = ctx.state.card.innerHTML;
assert.ok(html.includes('Day 15') && html.includes('Based on web search'), 'days and the web label shown'); assert.ok(html.includes('data-live="edit"'));
assert.ok(ledger.balance_daily < 150, 'credits were charged after the plan, and only then');
const afterBuild = ledger.balance_daily;

// 3. edit one day: the typed text goes in, the credit cost is charged after success, undo brings the old plan back
const planBefore = JSON.stringify(ctx.state.res.plan);
startEdit(ctx); await typed('make day 5 lighter');
assert.ok(ledger.balance_daily < afterBuild); assert.equal(ctx.state.history.length, 1);
assert.equal(ctx.state.res.plan.days[4].theme, 'Lighter day'); assert.ok(ctx.state.card.innerHTML.includes('Lighter day'));
assert.ok(said.some((s) => /day 5 was rewritten and every other day is exactly as before/.test(s)));

undo(ctx); assert.equal(JSON.stringify(ctx.state.res.plan), planBefore, 'undo restores the plan'); assert.equal(ctx.state.history.length, 0);
startEdit(ctx); await typed('make day 5 lighter');

// 4. re-layout: the cost is shown and a yes is needed, then the plan changes
ledger = { ...ledger, balance_packs: 300 }; const beforeRe = ledger.balance_daily + ledger.balance_packs;
const ctx2 = ctx; const rescript = ['No, keep']; ctx2.chips = (list, { next }) => { asked.push(list); const pick = rescript.shift(); next([list.find((x) => x.startsWith(pick)) ?? list[0]]); };
startEdit(ctx); await typed('one more night in Numazu'); assert.equal(ledger.balance_daily + ledger.balance_packs, beforeRe, 'a no costs nothing');
assert.ok(said.some((s) => /Nothing runs until you say yes/.test(s)));
rescript.push('Yes, do it'); startEdit(ctx); await typed('one more night in Numazu'); assert.ok(ledger.balance_daily + ledger.balance_packs < beforeRe, 'a yes is charged'); assert.equal(ctx.state.history.length, 2);

// 5. escaping: a name with markup from a web search never becomes markup
const evil = JSON.parse(JSON.stringify(ctx.state.res)); evil.names.places[Object.keys(evil.names.places)[0]] = '<img src=x onerror=alert(1)>';
evil.links = { by_slot: { 'hotel:x': { slot: 'hotel:x', label: 'H', text_only: false, links: [{ label: 'Bad', url: 'javascript:alert(1)', partner: 'x', sponsored: true }] } }, extra_checklist: [] };
evil.plan.bases[0].hotel_id = 'x'; evil.plan.overview = '<script>1</script>';
const eh = planHtml(evil, ctx); assert.ok(!/<img |<script>|javascript:/.test(eh), 'markup and bad links are neutralised');

// 6. not enough credit, or no writer: nothing is spent and the basic plan is shown
ledger = { ...ledger, balance_daily: 1, balance_packs: 0 }; fellBack = 0; said.length = 0;
await livePlan(mk([])); assert.equal(fellBack, 1); assert.ok(said.some((s) => /refills tomorrow/.test(s)));
globalThis.fetch = realFetch;
console.log('planner page flow: all checks passed');
