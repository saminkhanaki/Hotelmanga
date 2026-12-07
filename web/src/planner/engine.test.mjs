// Run: node src/planner/engine.test.mjs  (no packages). Checks the engine on the test anime.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildSketches, validatePlan, buildLookup } from './engine.js';
const idx = JSON.parse(readFileSync(new URL('../../../data/index.json', import.meta.url), 'utf8'));
const L = buildLookup(idx);
const cases = [[['demon-slayer'], 8], [['hyouka'], 6], [['spirited-away', 'your-name'], 10], [['death-note'], 5], [[], 7], [['demon-slayer', 'hyouka'], 14]];
for (const [anime, nights] of cases) for (const mix of ['anime_only', 'mostly_anime', 'equal_mix']) {
  const a = buildSketches(idx, { anime_ids: anime, nights, culture_mix: mix }, 1, L), b = buildSketches(idx, { anime_ids: anime, nights, culture_mix: mix }, 1, L);
  assert.ok(a.length > 0, `plans for ${anime} ${nights} ${mix}`);
  assert.deepEqual(a, b, 'deterministic for a seed');
  for (const p of a) { assert.deepEqual(validatePlan(idx, p, L), [], `${anime} ${mix} ${p.label}`); assert.equal(p.days.length, p.nights + 1, `${anime} ${nights} ${mix} ${p.label} days`); }
}
console.log('engine tests passed');
