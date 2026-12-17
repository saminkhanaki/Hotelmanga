// Runs the reference trip (Love Live Sunshine, Feb 2027) through the real Haiku writer and prints the plan and the real token use.
// Needs ANTHROPIC_API_KEY in the environment (it is never printed). Live hotel prices are simulated here, as the Agoda call is not wired in yet.
// Usage: ANTHROPIC_API_KEY=... node web/scripts/run-reference-plan.mjs [out.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { buildDataPack, packTokens } from '../../planner/src/index.ts';
import { writePlan, lintPlan } from '../functions/_lib/plan-write.js';
if (!process.env.ANTHROPIC_API_KEY) { console.error('Set ANTHROPIC_API_KEY first.'); process.exit(1); }
const root = new URL('../../', import.meta.url);
const rd = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const idx = rd('data/index.json'); const matrix = rd('data/travel-matrix.json');
idx.hotels = idx.hotels.filter((h) => h.planner_eligible !== false);
const brief = { ...rd('packages/contract/fixtures/briefs/01-two-adults-tokyo.json'), anime_ids: ['love-live-sunshine'], culture_mix: 'equal', travellers: { men: 1, women: 0, child_ages: [], pet: false }, nightly_cap_jpy: 16500, stay_styles: ['capsule-cyberpunk', 'ryokan', 'otaku-districts'], transport: 'rail_metro', pace: 'relaxed', side_interests: [] };
const window = { arrive_at: '2027-02-12T13:45', depart_at: '2027-02-26T23:30', arrival_airport: 'HND', departure_airport: 'HND', nights: 14, day1_mode: 'normal', last_day_mode: 'normal', assumed_time: false, short_stay: false };
const live = Object.fromEntries(idx.hotels.map((h, i) => [h.id, i % 7 === 0 ? undefined : 14000 + (i % 5) * 500]));
const pack = buildDataPack({ idx, matrix, brief, window, live });
console.log('pack ~tokens', packTokens(pack));
const env = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, LLM_MODEL: process.env.LLM_MODEL };
const t0 = Date.now();
const r = await writePlan(env, pack);
console.log('model', r.model, 'seconds', Math.round((Date.now() - t0) / 1000), 'usage', r.usage, 'stop', r.stop);
console.log('lint', lintPlan(r.plan ?? { overview: '', notes: [], days: [], bases: [], getting_around: [], booking_checklist: [] }));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ pack, plan: r.plan, usage: r.usage }, null, 1));
console.log(JSON.stringify(r.plan, null, 1).slice(0, 6000));
