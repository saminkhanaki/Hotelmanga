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
console.log('plan API: all checks passed');
