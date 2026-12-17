#!/usr/bin/env node
// Checks every hotel in data/hotels against the gate in scripts/lib/hotel-rules.json:
// score >= 7 and at least the minimum number of reviews of the platform the rating comes from (Google 30, Agoda 15).
// Hotels with a Samin exception pass. Hotels with no guest_rating are listed as unrated (not a failure).
// Exit 1 if any rated hotel fails. Usage: node scripts/check-hotel-gate.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES, passesGate, minReviewsFor } from './lib/hotel-rules.mjs';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'hotels');
const fails = [], unrated = [], bySource = {};
let total = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const h = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  total++;
  const g = h.guest_rating;
  if (!g) { unrated.push(h.id); continue; }
  bySource[g.platform] = (bySource[g.platform] || 0) + 1;
  if (!passesGate(h)) fails.push(`${h.id}: ${g.platform} score ${g.score}, ${g.reviews} reviews (needs score >= ${RULES.gate.min_guest_score} and >= ${minReviewsFor(g.platform)} reviews)`);
}
console.log(`hotels: ${total}; rated by source: ${JSON.stringify(bySource)}; unrated: ${unrated.length}; failing the gate: ${fails.length}`);
for (const x of fails) console.log('FAIL ' + x);
process.exit(fails.length ? 1 : 0);
