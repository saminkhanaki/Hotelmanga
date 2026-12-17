// Live check of the writer routes through handleApi (real Agoda + real model, costs a few cents): build -> edit one day -> undo.
// Usage: node web/scripts/test-plan-routes.mjs <.env> [model]
import { readFileSync } from 'node:fs';
import { handleApi } from '../functions/_lib/api.js';
import { readEnv } from './sky-store.mjs';
const env = readEnv(process.argv[2]); if (process.argv[3]) { env.LLM_MODEL = process.argv[3]; env.WRITER_MODEL = process.argv[3]; }
env.WRITER_MAX_TOKENS = '16000';
const root = new URL('../../', import.meta.url);
// data files are read from disk
const rd = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
env.ASSETS.fetch = async (u) => new Response(readFileSync(new URL('.' + new URL(u).pathname, root)), { headers: { 'content-type': 'application/json' } });
const post = async (route, body) => { const r = await handleApi(new Request('http://x/api/' + route, { method: 'POST', body: JSON.stringify(body) }), env); return { status: r.status, body: await r.json() }; };
const brief = { ...rd('packages/contract/fixtures/briefs/01-two-adults-tokyo.json'), anime_ids: ['love-live-sunshine'], culture_mix: 'equal', travellers: { men: 1, women: 0, child_ages: [], pet: false }, nightly_cap_jpy: 16500, stay_styles: ['capsule-cyberpunk', 'ryokan', 'otaku-districts'], transport: 'rail_metro', pace: 'relaxed', side_interests: [] };
// the live flight offer in the shared live-result shape (what /api/flights-live returns)
const flight_offer = { out: { from: 'IST', to: 'NRT', arriveAt: '2027-02-13T11:40:00' }, back: { from: 'NRT', to: 'IST', departAt: '2027-02-26T17:20:00' } };
const t0 = Date.now();
const b = await post('plan/build', { brief, flight_offer });
console.log('build', b.status, `${Math.round((Date.now() - t0) / 1000)}s`, b.body.error || '', 'days', b.body.plan?.days?.length, 'rounds', b.body.rounds, 'usage', JSON.stringify(b.body.usage), 'prices', JSON.stringify(b.body.prices), 'window', b.body.window?.arrive_at, '->', b.body.window?.depart_at, b.body.window?.nights + 'n');
if (!b.body.plan) process.exit(1);
console.log('bases', b.body.plan.bases.map((x) => `${x.region_id} ${x.nights}n ${x.hotel_id}`).join(' | '));
const e = await post('plan/edit', { plan: b.body.plan, pack: b.body.pack, text: 'Make day 4 lighter, one place less.' });
console.log('edit', e.status, JSON.stringify(e.body.classification), e.body.edit?.status, JSON.stringify(e.body.usage));
const h = await post('plan/edit', { plan: b.body.plan, pack: b.body.pack, text: 'Change my Kyoto hotel to something cheaper.' });
console.log('hotel change ->', JSON.stringify(h.body.classification), JSON.stringify(h.body.relayout?.estimate?.credits ?? h.body.question));
if (e.body.history) { const u = await post('plan/undo', { history: e.body.history }); console.log('undo', u.status, u.body.undone?.status); }
const s = await post('plan/search', { pack: b.body.pack, consent: { stage: 'asked' } });
console.log('search without consent ->', s.status, s.body.error);
