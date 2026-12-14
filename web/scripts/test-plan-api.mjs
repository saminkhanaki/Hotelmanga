// Calls the real /api/* handler (the same code Cloudflare runs) with the data files served from disk. No keys, no network.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { handleApi } from '../functions/_lib/api.js';

const root = new URL('../../', import.meta.url);
const env = { ASSETS: { fetch: async (u) => { const p = new URL(u).pathname.replace(/^\/data\//, ''); return new Response(readFileSync(new URL(`data/${p}`, root))); } } };
const brief = JSON.parse(readFileSync(new URL('packages/contract/fixtures/briefs/01-two-adults-tokyo.json', root), 'utf8'));
const post = async (route, body) => { const r = await handleApi(new Request(`https://x.test/api/${route}`, { method: 'POST', body: JSON.stringify(body) }), env); return { status: r.status, body: await r.json() }; };

let r = await post('flights/lock', { typed: { arrive_at: '2027-04-02T14:10', depart_at: '2027-04-12T17:40' } });
assert.equal(r.status, 200); assert.equal(r.body.window.nights, 10);
const window = r.body.window;

r = await post('plan/sketches', { brief, window, seed: 'a' });
assert.equal(r.status, 200); assert.deepEqual(r.body.sketches.map((s) => s.sketch_id), ['A', 'B', 'C']);

r = await post('plan/skeleton', { brief, window, seed: 'a', sketch_id: 'B' });
assert.equal(r.status, 200); assert.deepEqual(r.body.problems, []); assert.equal(r.body.skeleton.days.length, 11);
assert.equal(Object.keys(r.body.notes).length, 11);
const skeleton = r.body.skeleton;

const alloc = await post('stays/allocate', { bases: skeleton.bases, categories: ['capsule-cyberpunk', 'general'] });
assert.equal(alloc.status, 200);
const stay = alloc.body.stay_plan.stays[0];
r = await post('stays/propose', { brief, skeleton, stay });
assert.equal(r.status, 200); assert.ok(r.body.choice.book_ref); assert.ok(!('choices' in r.body));
r = await post('stays/alternatives', { brief, skeleton, stay, seen: [r.body.choice.hotel_id].filter(Boolean) });
assert.equal(r.status, 200); assert.ok(Array.isArray(r.body.choices)); assert.ok(!('count' in r.body) && !('total' in r.body));

r = await post('credits/estimate', { lines: [{ op: 'itinerary_day', units: 11 }, { op: 'itinerary_overhead', units: 1 }] });
assert.equal(r.status, 200); assert.equal(r.body.estimate.credits, 76); assert.equal(r.body.needs_confirmation, true);

// bad input is refused, never a crash
assert.equal((await post('plan/sketches', { brief: {}, window })).status, 400);
assert.equal((await post('plan/skeleton', { brief, window: { arrive_at: 'x' } })).status, 400);
assert.equal((await post('plan/skeleton', { brief, window, sketch_id: 'Z' })).status, 400);
assert.equal((await post('credits/estimate', { lines: [{ op: 'itinerary_day', units: 99999 }] })).status, 400);
assert.equal((await post('credits/estimate', { lines: [{ op: 'nope', units: 1 }] })).status, 400);
const get = await handleApi(new Request('https://x.test/api/plan/sketches'), env);
assert.equal(get.status, 405);
// ---- keyed routes with the outside services replaced by stubs (no network, no keys)
const realFetch = globalThis.fetch;
const keyed = { ...env, TRAVELPAYOUTS_TOKEN: 't', TRAVELPAYOUTS_MARKER: 'm1', ANTHROPIC_API_KEY: 'k' };
const postK = async (route, body, e = keyed) => { const r = await handleApi(new Request(`https://x.test/api/${route}`, { method: 'POST', body: JSON.stringify(body) }), e); return { status: r.status, body: await r.json() }; };
const lockedBrief = { ...brief, dates: { start_date: '2027-04-02', end_date: null, month: null, nights: 10 } };

// no key: flights say so, writer returns the template notes
r = await post('flights/offers', { origin: 'IST', brief: lockedBrief });
assert.equal(r.status, 200); assert.equal(r.body.available, false);
r = await post('plan/write', { skeleton });
assert.equal(r.status, 200); assert.equal(r.body.source, 'template'); assert.equal(Object.keys(r.body.notes).length, 11);

let tpCalls = 0;
globalThis.fetch = async (u, init) => {
  const url = String(u);
  if (url.startsWith('https://x.test/data/')) return realFetch(url);
  if (url.includes('api.travelpayouts.com')) { tpCalls++; const dep = new URL(url).searchParams.get('departure_at'); const dest = new URL(url).searchParams.get('destination'); return new Response(JSON.stringify({ data: [{ price: dest === 'NRT' ? 82000 : 90000, airline: 'TK', transfers: 0, duration: 800, departure_at: dep, return_at: new URL(url).searchParams.get('return_at') }] })); }
  if (url.includes('api.anthropic.com')) {
    const days = JSON.parse(JSON.parse(init.body).messages[0].content);
    return new Response(JSON.stringify({ content: [{ type: 'tool_use', input: { days: days.map((d) => ({ day: d.day, text: d.day === 2 ? 'Read more at https://evil.example today' : `Day ${d.day} is a relaxed day with time to enjoy ${d.visits[0] || 'the neighbourhood'}.` })) } }] }));
  }
  throw new Error('unexpected fetch ' + url);
};
const dataEnv = { ...keyed, ASSETS: { fetch: async (u) => env.ASSETS.fetch(u) } };
r = await postK('flights/offers', { origin: 'IST', brief: lockedBrief }, dataEnv);
assert.equal(r.status, 200); assert.equal(r.body.available, true); assert.ok(tpCalls > 0);
assert.ok(r.body.offers.length >= 1 && r.body.offers.length <= 3);
assert.ok(r.body.offers.every((o) => o.price.currency === 'JPY' && o.price.approx && o.outbound.assumed_time && o.nights >= 10 && /^https:\/\/www\.aviasales\.com\//.test(o.link)));
assert.ok(r.body.offers.some((o) => o.rank_tags.includes('cheapest')));
r = await postK('plan/write', { skeleton }, dataEnv);
assert.equal(r.status, 200); assert.equal(r.body.source, 'ai');
assert.ok(!/evil\.example/.test(JSON.stringify(r.body.notes)), 'a note with a link must be replaced by the template');
assert.match(r.body.notes['3'], /relaxed day/);

// Turnstile: with a secret set, a missing or wrong token is refused (the check call is stubbed)
const tsEnv = { ...dataEnv, TURNSTILE_SECRET: 's' };
globalThis.fetch = async (u, init) => String(u).includes('turnstile') ? new Response(JSON.stringify({ success: String(init.body).includes('response=good') })) : realFetch(u);
r = await postK('plan/write', { skeleton }, tsEnv); assert.equal(r.status, 403);
// Same writer through DeepSeek: only settings change (LLM_PROVIDER + key), no code change
globalThis.fetch = async (u, init) => {
  const url = String(u);
  if (url.startsWith('https://x.test/data/')) return realFetch(url);
  if (url.includes('api.deepseek.com')) {
    assert.match(init.headers.authorization, /^Bearer /);
    const body = JSON.parse(init.body); assert.equal(body.model, 'deepseek-chat');
    const days = JSON.parse(body.messages[1].content);
    return new Response(JSON.stringify({ choices: [{ message: { tool_calls: [{ function: { arguments: JSON.stringify({ days: days.map((d) => ({ day: d.day, text: `Day ${d.day}: a calm day with time for ${d.visits[0] || 'a stroll nearby'}.` })) }) } }] } }] }));
  }
  throw new Error('unexpected fetch ' + url);
};
const dsEnv = { ASSETS: env.ASSETS, LLM_PROVIDER: 'deepseek', DEEPSEEK_API_KEY: 'k' };
r = await postK('plan/write', { skeleton }, dsEnv);
assert.equal(r.body.source, 'ai'); assert.match(r.body.notes['3'], /calm day/);
const st = await (await handleApi(new Request('https://x.test/api/status'), dsEnv)).json();
assert.equal(st.config.llm_provider, 'deepseek'); assert.equal(st.config.writer, true);
assert.ok(JSON.stringify(st).indexOf('DEEPSEEK_API_KEY') >= 0 && !JSON.stringify(st).includes('"k"'));

// free text at any step: the "revise" step reaches the model with the brief and returns its structured answer
let reviseBody = null;
globalThis.fetch = async (u, init) => {
  if (String(u).includes('api.anthropic.com')) { reviseBody = JSON.parse(init.body); return new Response(JSON.stringify({ content: [{ type: 'tool_use', input: { origin_city: 'London', origin_iata: 'LON', earliest_start: '2027-02-05', latest_start: '2027-02-05', clarify: null } }] })); }
  return realFetch(u, init);
};
r = await postK('chat', { step: 'revise', text: 'I prefer Feb 5 departure from london', where: 'Flights', question: 'Best flights for you', brief: { origin: 'Istanbul', days: 14 } }, dataEnv);
assert.equal(r.status, 200); assert.equal(r.body.result.origin_iata, 'LON'); assert.equal(r.body.result.earliest_start, '2027-02-05');
assert.match(JSON.stringify(reviseBody), /Current planner step: Flights/); assert.match(JSON.stringify(reviseBody), /Istanbul/);
assert.ok(reviseBody.tools[0].input_schema.properties.clarify);
globalThis.fetch = realFetch;

// diagnostic route: shows whether the model really answers, with the provider's own error text (never the key)
globalThis.fetch = async (u) => String(u).includes('api.anthropic.com') ? new Response(JSON.stringify({ content: [{ type: 'tool_use', input: { ok: true } }] })) : realFetch(u);
let chk = await (await handleApi(new Request('https://x.test/api/llm-check'), dataEnv)).json(); assert.equal(chk.ok, true); assert.equal(chk.model, 'claude-haiku-5-5');
globalThis.fetch = async (u) => String(u).includes('api.anthropic.com') ? new Response(JSON.stringify({ error: { type: 'not_found_error', message: 'model: nope' } }), { status: 404 }) : realFetch(u);
chk = await (await handleApi(new Request('https://x.test/api/llm-check'), dataEnv)).json(); assert.equal(chk.ok, false); assert.match(chk.error, /answered 404: model: nope/);
chk = await (await handleApi(new Request('https://x.test/api/llm-check'), { ASSETS: env.ASSETS })).json(); assert.equal(chk.enabled, false);
globalThis.fetch = realFetch;

// Haiku robustness: stringified values, wrapped answers, plain-text chat, big output budget, forced vs optional tool use
let seen = null;
const haiku = (content, extra = {}) => async (u, init) => { if (String(u).includes('api.anthropic.com')) { seen = JSON.parse(init.body); return new Response(JSON.stringify({ content, stop_reason: 'tool_use', model: 'claude-haiku-5-5', ...extra })); } return realFetch(u, init); };
globalThis.fetch = haiku([{ type: 'tool_use', input: { min_days: '14', max_days: '14', anime_titles: '["Jujutsu Kaisen","Love Live! Sunshine!!"]', cities_min: '3', evidence: '{"dates":"2 weeks"}', pet: 'false', origin_city: 'null', cabin: 'Economy' } }]);
r = await postK('chat', { step: 'revise', text: 'two weeks, jujutsu kaisen and love live', where: 'Anime', brief: {}, animeList: ['Jujutsu Kaisen'] }, dataEnv);
assert.equal(r.body.result.min_days, 14); assert.deepEqual(r.body.result.anime_titles, ['Jujutsu Kaisen', 'Love Live! Sunshine!!']); assert.equal(r.body.result.cities_min, 3);
assert.deepEqual(r.body.result.evidence, { dates: '2 weeks' }); assert.equal(r.body.result.pet, false); assert.equal(r.body.result.origin_city, null); assert.deepEqual(r.body.result.cabin, ['Economy']);
assert.ok(seen.max_tokens >= 1000, 'revise needs a big output budget'); assert.ok(!seen.tool_choice || seen.tool_choice.type !== 'tool', 'revise lets the model chat in plain text');
globalThis.fetch = haiku([{ type: 'tool_use', input: { input: { origin_city: 'London' } } }]);
r = await postK('chat', { step: 'revise', text: 'from london', brief: {} }, dataEnv); assert.equal(r.body.result.origin_city, 'London');
globalThis.fetch = haiku([{ type: 'text', text: 'بله، فارسی بلدم. چه سفری مد نظر دارید؟' }]);
r = await postK('chat', { step: 'revise', text: 'فارسی هم بلدی؟', brief: {} }, dataEnv); assert.match(r.body.result.answer, /بله/);
globalThis.fetch = haiku([{ type: 'tool_use', input: { arrival_date: '2027-02-09', arrival_time: '18:10', departure_date: null, departure_time: null, evidence: { arrival: 'land in japan on 18:10' } } }]);
r = await postK('chat', { step: 'flighttimes', text: 'i depart at 6:20 9 feb and will land in japan on 18:10 same day', around: '2027-02-09' }, dataEnv);
assert.equal(r.body.result.arrival_time, '18:10'); assert.match(JSON.stringify(seen), /Trip date around: 2027-02-09/); assert.match(JSON.stringify(seen.messages), /LANDS in Japan|flighttimes/i);
globalThis.fetch = haiku([{ type: 'tool_use', input: { days: '[{"day":2,"ids":["a","b"],"why":"close together"}]' } }]);
r = await postK('chat', { step: 'itinerary', text: '', payload: { region: 'Tokyo', places: [{ id: 'a' }, { id: 'b' }] } }, dataEnv);
assert.equal(r.body.result.days[0].ids.length, 2); assert.match(JSON.stringify(seen.messages), /Region data/); assert.match(seen.messages[0].content, /"id":"a"/);
globalThis.fetch = haiku([], { stop_reason: 'max_tokens' });
r = await postK('chat', { step: 'revise', text: 'x', brief: {} }, dataEnv); assert.equal(r.body.error, 'no_result'); assert.match(r.body.message, /max_tokens/);
globalThis.fetch = haiku([{ type: 'tool_use', input: { ok: true } }]);
chk = await (await handleApi(new Request('https://x.test/api/llm-check'), dataEnv)).json(); assert.equal(chk.ok, true); assert.equal(chk.stop_reason, 'tool_use'); assert.equal(chk.answered_model, 'claude-haiku-5-5'); assert.ok(chk.extraction && chk.extraction.text.includes('jujutsu') && 'raw' in chk.extraction && 'meta' in chk.extraction && Array.isArray(chk.extraction.local_anime_scan));
for (const [st, cat] of [[401, 'key_rejected'], [404, 'model_or_url_not_found'], [400, 'request_rejected'], [529, 'provider_down']]) {
  globalThis.fetch = async (u) => String(u).includes('api.anthropic.com') ? new Response(JSON.stringify({ error: { message: 'x' } }), { status: st }) : realFetch(u);
  chk = await (await handleApi(new Request('https://x.test/api/llm-check'), dataEnv)).json(); assert.equal(chk.category, cat, String(st));
}
globalThis.fetch = realFetch;
console.log('plan API: all checks passed');
globalThis.fetch = haiku([{ type: 'tool_use', input: { plans: '[{"name":"Anime first","why":"x","regions":[{"pf":"Tokyo","nights":6}]}]' } }]);
r = await postK('chat', { step: 'plans', text: '', payload: { total_nights: 10, candidates: [{ pf: 'Tokyo' }] } }, dataEnv);
assert.equal(r.body.result.plans[0].regions[0].nights, 6); assert.match(seen.messages[0].content, /Brief and candidates/);
