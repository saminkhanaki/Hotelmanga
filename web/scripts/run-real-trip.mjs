// Real run (4-m15..m22): live Agoda prices (JPY) + one SerpApi flight check + the plan writer with a chosen model, with real token use.
// Keys come from a .env file (never printed). Usage:
//   node web/scripts/run-real-trip.mjs <path-to-.env> <out-dir> [--models=claude-haiku-5-5,claude-sonnet-5-5] [--origin=IST]
// Cost: at most 4 Agoda calls, at most 2 SerpApi searches, and one writer run (plus up to 3 repair rounds) per model.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { buildDataPack, packTokens } from '../../planner/src/index.ts';
import { buildPlan } from '../functions/_lib/plan-build.js';
import { lintPlan } from '../functions/_lib/plan-write.js';
import agoda from '../functions/_lib/providers/agoda.js';
import serpapi from '../functions/_lib/providers/serpapi.js';
import { readEnv, makeStore } from './sky-store.mjs';

const args = process.argv.slice(2);
const envPath = args[0], outDir = args[1];
const opt = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d;
const models = opt('models', 'claude-haiku-5-5,claude-sonnet-5-5').split(',');
const origin = opt('origin', 'IST');
const env = readEnv(envPath); mkdirSync(outDir, { recursive: true });
env.WRITER_MAX_TOKENS = '16000'; env.__store = makeStore(outDir + '/../store.json');
for (const k of ['ANTHROPIC_API_KEY', 'AGODA_API_KEY', 'SERPAPI_KEY']) if (!env[k]) { console.error('missing key in .env:', k); process.exit(1); }

const root = new URL('../../', import.meta.url);
const rd = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const idx = rd('data/index.json'); const matrix = rd('data/travel-matrix.json');
idx.hotels = idx.hotels.filter((h) => h.planner_eligible !== false);
const brief = { ...rd('packages/contract/fixtures/briefs/01-two-adults-tokyo.json'), anime_ids: ['love-live-sunshine'], culture_mix: 'equal', travellers: { men: 1, women: 0, child_ages: [], pet: false }, nightly_cap_jpy: 16500, stay_styles: ['capsule-cyberpunk', 'ryokan', 'otaku-districts'], transport: 'rail_metro', pace: 'relaxed', side_interests: [] };
const arriveDay = '2027-02-12', departDay = '2027-02-26';

// 1) flights: one live check (<= 2 SerpApi searches)
let flight = null;
try { flight = await serpapi.run(env, { origin, destination: 'tokyo', depart: arriveDay, return: departDay, adults: 1, currency: 'USD' }); }
catch (e) { console.log('flights failed:', e.message); }
const o = flight?.offers?.[0];
console.log('flights:', flight?.state, o ? `${o.price} ${flight.currency} out ${o.out?.departAt}->${o.out?.arriveAt} (${o.out?.from}>${o.out?.to}) back ${o.back?.departAt}->${o.back?.arriveAt}` : '(no offer, using assumed times)');
const arriveAt = o?.out?.arriveAt?.slice(0, 16) ?? `${arriveDay}T13:45`;
const departAt = o?.back?.departAt?.slice(0, 16) ?? `${departDay}T23:30`;
const nightsOf = (a, b) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000);
const stayDay = arriveAt.slice(0, 10);
const window = { arrive_at: arriveAt, depart_at: departAt, arrival_airport: o?.out?.to === 'NRT' ? 'NRT' : 'HND', departure_airport: o?.back?.from === 'NRT' ? 'NRT' : 'HND', nights: nightsOf(arriveAt, departAt), day1_mode: 'normal', last_day_mode: 'normal', assumed_time: !o, short_stay: false };

// 2) price only the hotels the pack would show: unknown hotels get a placeholder price, the pack shows its top ones, we price those for real, repeat (max 4 rounds)
const live = {}; const known = new Set(); let avail = 0, sold = 0, calls = 0;
for (let round = 0; round < 4; round++) {
  const placeholder = Object.fromEntries(idx.hotels.map((h) => [h.id, known.has(h.id) ? live[h.id] : 15000]));
  const dry = buildDataPack({ idx, matrix, brief, window, live: placeholder });
  if (round === 0) console.log('regions:', dry.regions.map((r) => r.id).join(', '));
  const ids = [...new Set(dry.regions.flatMap((r) => Object.values(r.hotels).flat().map((h) => h.id)))].filter((id) => !known.has(id));
  if (!ids.length) break;
  const hs = ids.map((id) => idx.hotels.find((h) => h.id === id)).filter(Boolean);
  for (const h of hs) known.add(h.id);
  for (let i = 0; i < hs.length; i += 12) {
    const r = await agoda.run(env, { hotels: hs.slice(i, i + 12).filter((h) => h.agoda_hotel_id), checkin: stayDay, checkout: addDays(stayDay, 3), adults: 1, children: 0, currency: 'JPY' }); calls++;
    for (const [id, v] of Object.entries(r.prices)) { if (v.available && v.per_night) { live[id] = Math.round(v.per_night); avail++; } else { live[id] = null; sold++; } }
  }
  for (const h of hs) if (live[h.id] === undefined) live[h.id] = null;
}
console.log(`Agoda: ${calls} calls, ${avail} priced, ${sold} sold out, ${known.size - avail - sold} without id/unknown`);
function addDays(d, n) { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
writeFileSync(outDir + '/live-prices.json', JSON.stringify({ stayDay, live, flight: o ? { price: o.price, currency: flight.currency, out: o.out, back: o.back } : null }, null, 1));

const pack = buildDataPack({ idx, matrix, brief, window, live });
console.log('pack ~tokens', packTokens(pack), '| hotels in pack:', pack.regions.reduce((n, r) => n + Object.values(r.hotels).flat().length, 0));

// 3) the writer, once per model
for (const model of models) {
  const t0 = Date.now();
  const r = await buildPlan({ ...env, LLM_MODEL: model, WRITER_MODEL: model }, pack, { bank: idx });
  const secs = Math.round((Date.now() - t0) / 1000);
  const days = r.plan?.days?.length ?? 0;
  console.log(`\n== ${model}: ${secs}s, rounds ${r.rounds}, calls ${r.usage.calls}, tokens in ${r.usage.in} out ${r.usage.out}, days ${days}, errors left ${r.errors.length}, lint ${r.plan ? lintPlan(r.plan).length : '-'}`);
  for (const e of r.errors.slice(0, 5)) console.log('   error', e.code, e.detail?.slice?.(0, 140));
  writeFileSync(`${outDir}/plan-${model}.json`, JSON.stringify({ model, secs, usage: r.usage, rounds: r.rounds, errors: r.errors, notes: r.notes, plan: r.plan }, null, 1));
}
