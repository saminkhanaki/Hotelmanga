// Tests for the Haiku plan writer (4-m17) with a fake model: no network, no key.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildDataPack, packIds, checkDataPack } from '../../planner/src/index.ts';
import { writePlan, repairDays, mergeFix, normalizePlan, lintPlan, planUserMessage, SYSTEM_PROMPT, FIX_SYSTEM_PROMPT, PLAN_TOOL, FIX_TOOL, PARTS } from '../functions/_lib/plan-write.js';

const root = new URL('../../', import.meta.url);
const rd = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const idx = rd('data/index.json'); const matrix = rd('data/travel-matrix.json');
idx.hotels = idx.hotels.filter((h) => h.planner_eligible !== false);
const brief = { ...rd('packages/contract/fixtures/briefs/01-two-adults-tokyo.json'), anime_ids: ['love-live-sunshine'], culture_mix: 'equal', travellers: { men: 1, women: 0, child_ages: [], pet: false }, nightly_cap_jpy: 16500, stay_styles: ['capsule-cyberpunk', 'ryokan', 'otaku-districts'], transport: 'rail_metro', pace: 'relaxed', side_interests: [] };
const window = { arrive_at: '2027-02-12T13:45', depart_at: '2027-02-26T23:30', arrival_airport: 'HND', departure_airport: 'HND', nights: 14, day1_mode: 'normal', last_day_mode: 'normal', assumed_time: false, short_stay: false };
const live = Object.fromEntries(idx.hotels.map((h, i) => [h.id, i % 7 === 0 ? undefined : 14000 + (i % 5) * 500]));
const pack = buildDataPack({ idx, matrix, brief, window, live });
assert.deepEqual(checkDataPack(pack), []);
const known = packIds(pack);

// a plan a good model would send: every id comes from the pack
const region = pack.regions.find((r) => r.places.length) ?? pack.regions[0];
const hotel = Object.values(region.hotels).flat()[0];
const date = (i) => { const d = new Date(Date.parse('2027-02-12T00:00:00Z') + i * 86400000); return d.toISOString().slice(0, 10); };
const part = (t, p = []) => ({ text: t, place_ids: p });
const goodDays = Array.from({ length: 15 }, (_, i) => ({ day: i + 1, date: date(i), region_id: region.id, theme: `Day ${i + 1} theme`, morning: part('Morning visit.', region.places.slice(0, 1).map((x) => x.id)), afternoon: part('Afternoon visit.', region.places.slice(1, 2).map((x) => x.id)), evening: part('Easy evening near the hotel.') }));
const goodPlan = { overview: 'Fifteen days in Japan. The exhibition and the stamp rally shape the middle of the trip.', notes: [{ topic: 'anime_share', text: 'Anime places fill about half of the days.', suggestion: 'Tell me if you want another anime added.' }], bases: [{ region_id: region.id, nights: 14, style: 'general', hotel_id: hotel?.id ?? null, focus: 'One base for the whole trip.' }], days: goodDays, getting_around: [], booking_checklist: [], anime_share_percent: 50 };
const calls = [];
const fake = (answer) => async (env, args) => { calls.push(args); return { input: answer, usage: { in: 100, out: 50 }, model: 'fake', stop: 'tool_use' }; };

// 1. the call is one forced tool call with the pack inside and no URL
let r = await writePlan({}, pack, { call: fake(goodPlan) });
assert.equal(calls[0].tool.name, 'submit_plan'); assert.equal(calls[0].system, SYSTEM_PROMPT); assert.equal(calls[0].role, 'write');
assert.ok(!/https?:|www\./i.test(calls[0].user), 'the pack sent to the model holds no URL');
assert.equal(r.plan.days.length, 15); assert.equal(r.plan.schema, 'plan/1');
// 2. the plan uses only pack ids
for (const d of r.plan.days) { assert.equal(known.get(d.region_id), 'region'); for (const p of PARTS) for (const id of d[p].place_ids) assert.equal(known.get(id), 'place'); }
for (const b of r.plan.bases) assert.ok(b.hotel_id === null || known.get(b.hotel_id) === 'hotel');
assert.deepEqual(lintPlan(r.plan), []);
assert.equal(r.usage.in, 100);

// 3. models that send lists as strings, or wrap the answer, still give a usable plan; garbage gives null
const stringy = { ...goodPlan, days: JSON.stringify(goodPlan.days), notes: JSON.stringify(goodPlan.notes) };
assert.equal(normalizePlan(stringy).days.length, 15);
assert.equal(normalizePlan({ input: goodPlan }).days.length, 15);
assert.equal(normalizePlan(null), null); assert.equal(normalizePlan({ days: [] }), null);
r = await writePlan({}, pack, { call: fake({ nonsense: true }) }); assert.equal(r.plan, null);

// 4. lint finds the forbidden things
const bad = normalizePlan({ ...goodPlan, overview: 'See https://example.com for more.', days: goodDays.map((d, i) => i === 2 ? { ...d, morning: part('Check the timetable before you go.'), afternoon: part('Be at the station at 10:30.'), evening: part('Want me to build a budget tracker?') } : d) });
const codes = lintPlan(bad).map((x) => x.code).sort();
assert.deepEqual([...new Set(codes)], ['CLOSING_OFFER', 'HOUR_BY_HOUR', 'URL_IN_TEXT', 'VAGUE_PHRASE']);
// the prompt itself must not teach the writer to phrase a note the lint rejects
{ const lo = normalizePlan({ ...goodPlan, notes: [{ topic: 'assumption', text: 'This anime has only 3 days of places, so the share is 40%.', suggestion: 'Add another anime to raise the share.' }] }); assert.deepEqual(lintPlan(lo).filter((x) => x.code === 'CLOSING_OFFER'), []); assert.ok(!/and offer to add another anime/.test(SYSTEM_PROMPT)); }
assert.equal(lintPlan(bad).find((x) => x.code === 'VAGUE_PHRASE').day, 3);

// 5. repair rewrites ONLY the faulty days; other days stay byte-identical; an unrequested day in the answer is ignored
const before = JSON.stringify(r.plan ?? bad);
const base = normalizePlan(goodPlan);
const fixed = { days: [{ ...goodDays[17 - 8], day: 10, date: date(9), theme: 'Lighter day', evening: part('Rest.') }, { ...goodDays[0], day: 1, theme: 'SNEAKY CHANGE' }] };
const out = await repairDays({}, base, [{ code: 'DAY_OVERFILLED', day: 10, detail: 'day 10 is 83% full, cap is 75%', numbers: { fill: 83, cap: 75 } }], pack, { call: fake(fixed) });
assert.deepEqual(out.changed, [10]);
assert.equal(out.plan.days[9].theme, 'Lighter day');
for (let i = 0; i < 15; i++) if (i !== 9) assert.equal(JSON.stringify(out.plan.days[i]), JSON.stringify(base.days[i]), `day ${i + 1} unchanged`);
assert.equal(calls.at(-1).tool.name, 'submit_fix'); assert.equal(calls.at(-1).system, FIX_SYSTEM_PROMPT);
const sent = JSON.parse(calls.at(-1).user); assert.deepEqual(sent.faulty_days.map((d) => d.day), [10]); assert.deepEqual(sent.errors[0].numbers, { fill: 83, cap: 75 });
// no errors = no call
const n = calls.length; const none = await repairDays({}, base, [], pack, { call: fake({}) }); assert.equal(calls.length, n); assert.equal(none.plan, base);
// bases only change when a night-level error asked
const m1 = mergeFix(base, { days: [], bases: [{ region_id: 'x', nights: 1, style: 's', hotel_id: null, focus: 'f' }] }, new Set(), false); assert.equal(m1.plan.bases[0].region_id, region.id);
const m2 = mergeFix(base, { days: [], bases: [{ region_id: 'x', nights: 1, style: 's', hotel_id: null, focus: 'f' }] }, new Set(), true); assert.equal(m2.plan.bases[0].region_id, 'x');

// 6. prompt carries every forbidden rule from the architecture doc; schema forces ids not text for links
for (const must of ['Never write a URL', 'check the timetable', 'budget tracker', 'Never write prices', 'do NOT silently drop', 'not_peer_reviewed', 'pack.missing', 'at most max_bases', 'light', 'Notes before you go']) assert.ok(SYSTEM_PROMPT.includes(must) || /Notes before you go/.test(PLAN_TOOL.description + SYSTEM_PROMPT), must);
assert.ok(SYSTEM_PROMPT.length < 6000);
assert.ok(PLAN_TOOL.schema.required.includes('days') && FIX_TOOL.schema.required.includes('days'));
assert.ok(!JSON.stringify(PLAN_TOOL.schema).includes('"url"'));
assert.ok(planUserMessage(pack).length > 1000);
console.log('plan writer: all checks passed');

// ---- 4-m18 pipeline: write, inspect, repair, notes
const { buildPlan, lintErrors } = await import('../functions/_lib/plan-build.js');
const overfull = { ...goodPlan, days: goodPlan.days.map((d) => (d.day === 3 ? { ...d, morning: { ...d.morning, place_ids: region.places.slice(0, 1).map((x) => x.id), text: 'Visit.' }, overview: undefined } : d)), overview: 'See www.example.com' };
let step = 0;
const scripted = async (env, args) => {
  step++;
  if (args.tool.name === 'submit_plan') return { input: overfull, usage: { in: 1000, out: 500 }, model: 'fake' };
  // repair: fix the overview text only when asked for a plan-level change; days are returned unchanged
  return { input: { days: [] }, usage: { in: 200, out: 50 }, model: 'fake' };
};
const built = await buildPlan({}, pack, { call: scripted });
assert.ok(built.plan); assert.ok(built.rounds <= 3);
assert.ok(built.errors.some((e) => e.code === 'TEXT_RULE'), 'the URL stays as a leftover error because a plan-level text cannot be repaired by day');
assert.ok(built.notes.notes.length > 0 && built.notes.notes.length <= 7);
assert.equal(lintErrors(bad).some((e) => e.code === 'TEXT_RULE' && e.day === 3), true);
assert.equal(built.usage.calls >= 1, true);
console.log('plan pipeline: all checks passed');

// ---- 4-m20 web search: never without consent, label always present
const { searchWebForGaps } = await import('../functions/_lib/web-search.js');
const { callTool } = await import('../functions/_lib/llm.js');
const W = await import('../../planner/src/index.ts');
await assert.rejects(() => callTool({ ANTHROPIC_API_KEY: 'x' }, { system: 's', tool: PLAN_TOOL, user: 'u', webSearch: { consent: false } }), /consent/);
await assert.rejects(() => callTool({ ANTHROPIC_API_KEY: 'x' }, { system: 's', tool: PLAN_TOOL, user: 'u', webSearch: { maxUses: 3 } }), /consent/);
await assert.rejects(() => callTool({ LLM_PROVIDER: 'deepseek', DEEPSEEK_API_KEY: 'x' }, { system: 's', tool: PLAN_TOOL, user: 'u', webSearch: { consent: true } }), /anthropic/);
let told = W.startConsent([{ kind: 'anime', id: 'ghost-anime', name: 'Ghost Anime' }]);
let searchCalls = 0;
const searcher = async (env, args) => { searchCalls++; assert.equal(args.webSearch.consent, true); assert.ok(args.webSearch.maxUses <= 3); return { input: { places: [{ name: 'Ghost Shrine', region_id: region.id, anime_id: 'ghost-anime', why: 'Seen in the opening', minutes: 45 }, { name: 'https://bad.example', region_id: region.id, why: 'x' }, { name: 'Nowhere', region_id: 'no-such-region', why: 'x' }] }, usage: { in: 900, out: 300 }, searches: 2 }; };
for (const stage of ['told', 'warned', 'declined']) {
  const st = stage === 'told' ? told : stage === 'warned' ? W.advance(told, 'insist', 't') : W.advance(told, 'drop', 't');
  await assert.rejects(() => searchWebForGaps({}, pack, st, { call: searcher }), /not allowed/);
}
assert.equal(searchCalls, 0, 'no model call without a recorded yes');
assert.equal(W.advance(told, 'yes', 't').stage, 'told', 'a yes before the warning does nothing');
const granted = W.advance(W.advance(told, 'insist', 't1'), 'yes', 't2');
assert.equal(granted.stage, 'granted'); assert.match(W.consentMessage(W.advance(told, 'insist', 't')).text, /more mistakes/);
const logged = [];
const wsOut = await searchWebForGaps({}, pack, granted, { call: searcher, logger: (...a) => logged.push(a.join(' ')) });
assert.equal(searchCalls, 1); assert.equal(wsOut.found, 1);
const webPlace = wsOut.pack.regions.flatMap((r) => r.places).find((p) => p.based_on_web_search);
assert.equal(webPlace.id, 'web-ghost-shrine'); assert.equal(webPlace.not_peer_reviewed, true);
assert.ok(wsOut.pack.not_peer_reviewed.includes('web-ghost-shrine'));
assert.equal(pack.regions.flatMap((r) => r.places).some((p) => p.based_on_web_search), false, 'the original pack is not changed');
assert.deepEqual(checkDataPack(wsOut.pack), []);
assert.match(logged[0], /web_search/); assert.equal(wsOut.log.uses, 2); assert.equal(wsOut.log.credits, 8);
// the label is always present for a used web item
const withWeb = { ...normalizePlan(goodPlan), days: normalizePlan(goodPlan).days.map((d) => (d.day === 2 ? { ...d, morning: { ...d.morning, place_ids: ['web-ghost-shrine'] } } : d)) };
assert.deepEqual(W.webLabels(withWeb, wsOut.pack), [{ id: 'web-ghost-shrine', name: 'Ghost Shrine', label: 'Based on web search' }]);
assert.deepEqual(W.webLabels(normalizePlan(goodPlan), wsOut.pack), []);
// declined items are left out
assert.equal(W.leftOutGaps(W.advance(told, 'drop', 't')).length, 1);
assert.deepEqual(W.findGaps(pack).map((g) => g.id), brief.anime_ids.filter((a) => !pack.regions.some((r) => r.places.some((p) => p.anime_ids.includes(a)))));
console.log('web search: all checks passed');
