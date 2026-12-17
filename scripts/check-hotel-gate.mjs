#!/usr/bin/env node
// Checks every hotel in data/hotels against the gate in scripts/lib/hotel-rules.json:
// score >= 7 and at least the minimum number of reviews of the platform the rating comes from (Google 30, Agoda 15).
// Hotels with a Samin exception pass. A hotel with no guest_rating or no review count FAILS (Samin 2026-12-17: they are removed from the bank).
// Hotels with planner_eligible false are skipped (they are hidden from the planner). Exit 1 if any other hotel fails. Usage: node scripts/check-hotel-gate.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES, passesGate, minReviewsFor } from './lib/hotel-rules.mjs';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'hotels');
const fails = [], unrated = [], hidden = [], bySource = {};
let total = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const h = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  total++;
  const g = h.guest_rating;
  if (h.planner_eligible === false) { hidden.push(h.id); continue; } // hidden from the planner by Samin: not offered, so not checked
  if (!g) unrated.push(h.id);
  else bySource[g.platform] = (bySource[g.platform] || 0) + 1;
  if (!passesGate(h)) fails.push(g ? `${h.id}: ${g.platform} score ${g.score}, ${g.reviews} reviews (needs score >= ${RULES.gate.min_guest_score} and >= ${minReviewsFor(g.platform)} reviews)` : `${h.id}: no guest_rating`);
}
console.log(`hotels: ${total}; rated by source: ${JSON.stringify(bySource)}; unrated: ${unrated.length}; hidden from the planner: ${hidden.length}; failing the gate: ${fails.length}`);
for (const x of fails) console.log('FAIL ' + x);
process.exit(fails.length ? 1 : 0);
