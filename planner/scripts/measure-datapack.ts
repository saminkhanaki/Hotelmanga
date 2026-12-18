// Usage: node planner/scripts/measure-datapack.ts > docs/datapack-token-report.md
import { readFileSync } from 'node:fs';
import { buildDataPack, packTokens, PACK_LIMITS } from '../src/index.ts';
import type { PackIndex } from '../src/index.ts';
const root = new URL('../../', import.meta.url);
const idx = JSON.parse(readFileSync(new URL('data/index.json', root), 'utf8')) as PackIndex;
const matrix = JSON.parse(readFileSync(new URL('data/travel-matrix.json', root), 'utf8'));
const brief = (n: string) => JSON.parse(readFileSync(new URL(`packages/contract/fixtures/briefs/${n}.json`, root), 'utf8'));
const win = (a: string, d: string, n: number) => ({ arrive_at: a, depart_at: d, arrival_airport: 'HND', departure_airport: 'HND', nights: n, day1_mode: 'normal', last_day_mode: 'normal', assumed_time: false, short_stay: n < 10 });
const eligible = idx.hotels.filter((h) => h.planner_eligible !== false);
const live = Object.fromEntries(eligible.map((h, i) => [h.id, i % 7 === 0 ? undefined : 14000 + (i % 5) * 500]));
const ref = { ...brief('01-two-adults-tokyo'), anime_ids: ['love-live-sunshine'], culture_mix: 'equal', travellers: { men: 1, women: 0, child_ages: [], pet: false }, nightly_cap_jpy: 16500, stay_styles: ['capsule-cyberpunk', 'ryokan', 'otaku-districts'], transport: 'rail_metro', pace: 'relaxed', side_interests: [] };
const trips: [string, any, any][] = [
  ['Reference: Love Live Sunshine, 14 nights, Feb 2027', ref, win('2027-02-12T13:45', '2027-02-26T23:30', 14)],
  ['Two adults, Death Note + Suzume, 10 nights, Apr 2027', brief('01-two-adults-tokyo'), win('2027-04-02T14:10', '2027-04-12T17:40', 10)],
  ['Family with children, 10 nights, Apr 2027', brief('04-family-with-children'), win('2027-04-02T14:10', '2027-04-12T17:40', 10)],
];
console.log('# Data pack token-size report (4-m16)\n');
console.log(`Shortlist limits: ${JSON.stringify(PACK_LIMITS)}. Tokens are estimated as JSON characters / 4 (English and ids); a real tokenizer count will differ by roughly 10-20%.\n`);
console.log('| Trip | Regions | Places | Hotels | Events | Characters | ~Tokens |\n| --- | --- | --- | --- | --- | --- | --- |');
for (const [name, b, w] of trips) {
  const p = buildDataPack({ idx, matrix, brief: b, window: w, live });
  const places = p.regions.reduce((s, r) => s + r.places.length, 0);
  const hotels = p.regions.reduce((s, r) => s + Object.values(r.hotels).flat().length, 0);
  console.log(`| ${name} | ${p.regions.length} | ${places} | ${hotels} | ${p.events.length} | ${JSON.stringify(p).length} | ${packTokens(p)} |`);
}
console.log('\nNo-venue, no-ticket and no-transfer tables are empty today (4-m21), so those parts add nothing yet; when filled, venues add up to 6 per region.');
