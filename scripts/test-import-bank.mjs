#!/usr/bin/env node
// Runs scripts/import-bank.mjs on the sample sheets in docs/bank-samples and checks the outcome.
// Nothing is written into data/ (no --into-repo). Usage: node scripts/test-import-bank.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bank-test-'));
let failed = 0;
const run = (kind, csv) => spawnSync('node', [path.join(root, 'scripts/import-bank.mjs'), kind, path.join(root, 'docs/bank-samples', csv), '--out', out, '--today', '2026-12-09'], { encoding: 'utf8' });
const expect = (name, cond, detail = '') => { if (!cond) { failed++; console.error(`FAIL ${name} ${detail}`); } else console.log(`ok   ${name}`); };
const rec = (folder, id) => JSON.parse(fs.readFileSync(path.join(out, folder, `${id}.json`), 'utf8'));

let r = run('venue', 'venue.sample.csv');
expect('venue: 2 good rows, bad row rejected, exit 1', r.status === 1 && /records ready: 2/.test(r.stdout) && /ERROR: 2/.test(r.stdout), r.stdout);
expect('venue: coordinates read from the Maps link', rec('venues', 'example-ramen-akihabara').coord_source === 'maps-link' && rec('venues', 'example-ramen-akihabara').lat === 35.6984);
expect('venue: bad row not written', !fs.existsSync(path.join(out, 'venues', 'bad-row-wrong-kind.json')));
r = run('ticket', 'ticket.sample.csv');
expect('ticket: ok', r.status === 0 && /records ready: 1/.test(r.stdout), r.stdout);
r = run('transport', 'transport.sample.csv');
expect('transport: ok', r.status === 0 && /records ready: 1/.test(r.stdout), r.stdout);
r = run('event', 'event.sample.csv');
expect('event: spot with parent event is imported, bad row rejected', r.status === 1 && /records ready: 1/.test(r.stdout) && rec('events', 'example-rally-spot-numazu-info').parent_event_id === 'shizuoka-anime-model-spot-stamp-rally' && rec('events', 'example-rally-spot-numazu-info').typical_month === 11, r.stdout);
r = run('hotel-fields', 'hotel-fields.sample.csv');
expect('hotel-fields: patch for an existing hotel', r.status === 0 && rec('hotel_patches', '9h-nine-hours-suidobashi').patch.is_capsule === true, r.stdout);
r = run('hotels', 'hotels.sample.csv');
const h = rec('hotels', 'example-manga-hotel-akihabara');
expect('hotels: new hotel draft with cluster score and prefecture from the cluster name', r.status === 0 && h.status === 'draft' && h.cluster_scores[0].extra_points === 4 && h.prefecture === 'Tokyo', r.stdout);
expect('hotels: existing hotel gets a cluster_scores patch, not a new record', fs.existsSync(path.join(out, 'hotel_cluster_patches', '9h-nine-hours-suidobashi.json')));
fs.rmSync(out, { recursive: true, force: true });
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
console.log('import-bank tests passed');
