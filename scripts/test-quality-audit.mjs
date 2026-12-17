#!/usr/bin/env node
// Tests the quality_class audit tools on a temporary copy of three hotel records. Usage: node scripts/test-quality-audit.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-test-'));
fs.mkdirSync(path.join(tmp, 'data/hotels'), { recursive: true });
const ids = ['9h-nine-hours-suidobashi', 'rickshaw-inn', 'ace-hotel-kyoto'];
for (const id of ids) fs.copyFileSync(path.join(root, 'data/hotels', `${id}.json`), path.join(tmp, 'data/hotels', `${id}.json`));
const rec = (id) => JSON.parse(fs.readFileSync(path.join(tmp, 'data/hotels', `${id}.json`), 'utf8'));
let failed = 0;
const expect = (name, cond, detail = '') => { if (!cond) { failed++; console.error(`FAIL ${name} ${detail}`); } else console.log(`ok   ${name}`); };
const run = (csv, ...extra) => { const f = path.join(tmp, 'r.csv'); fs.writeFileSync(f, csv); return spawnSync('node', [path.join(root, 'scripts/import-quality-audit.mjs'), f, ...extra], { encoding: 'utf8', env: { ...process.env, HM_DATA_ROOT: tmp } }); };
const H = 'hotel_id,quality_class,confidence,photos_seen,reason\n';

let r = run(`${H}9h-nine-hours-suidobashi,budget,high,6,"Capsule pods, shared bath"\nrickshaw-inn,unknown,low,0,\nace-hotel-kyoto,,,,\n`, '--write');
expect('valid + unknown rows: exit 0, only the valid one written', r.status === 0 && rec('9h-nine-hours-suidobashi').quality_class === 'budget' && rec('9h-nine-hours-suidobashi').quality_class_source === 'photo-audit' && !('quality_class' in rec('rickshaw-inn')) && !('quality_class' in rec('ace-hotel-kyoto')), r.stdout + r.stderr);
expect('hotels left unknown stay without the field (never null or invented)', !('quality_class' in rec('ace-hotel-kyoto')));

r = run(`${H}rickshaw-inn,premium,high,5,Nice\n`);
expect('invalid class rejected', r.status === 1 && /must be one of budget, mid, prime, luxury/.test(r.stdout), r.stdout);
r = run(`${H}rickshaw-inn,mid,high,0,Nice\n`);
expect('class without photos seen rejected', r.status === 1 && /photos_seen/.test(r.stdout), r.stdout);
r = run(`${H}rickshaw-inn,mid,high,4,\n`);
expect('class without reason rejected', r.status === 1 && /reason is required/.test(r.stdout), r.stdout);
r = run(`${H}no-such-hotel,mid,high,4,x\n`);
expect('unknown hotel id rejected', r.status === 1 && /no hotel record/.test(r.stdout), r.stdout);
r = run(`${H}rickshaw-inn,mid,high,4,a\nrickshaw-inn,prime,high,4,b\n`);
expect('duplicate id rejected', r.status === 1 && /duplicate/.test(r.stdout), r.stdout);
r = run(`${H}rickshaw-inn,mid,low,4,a\n`, '--write');
expect('low confidence held back by default', r.status === 0 && !('quality_class' in rec('rickshaw-inn')) && /held back/.test(r.stdout), r.stdout);
r = run(`${H}rickshaw-inn,mid,low,4,a\n`, '--write', '--accept-low');
expect('--accept-low imports it', rec('rickshaw-inn').quality_class === 'mid');
r = run(`${H}rickshaw-inn,prime,high,4,b\n`, '--write');
expect('existing value kept without --overwrite', rec('rickshaw-inn').quality_class === 'mid' && /kept the old value/.test(r.stdout));
r = run(`${H}rickshaw-inn,prime,high,4,b\n`, '--write', '--overwrite');
expect('--overwrite replaces it', rec('rickshaw-inn').quality_class === 'prime');
r = run(`hotel_id,quality_class\nrickshaw-inn,mid\n`);
expect('missing columns reported', r.status === 2 && /Missing column/.test(r.stderr));
r = run(`${H}ace-hotel-kyoto,luxury,high,5,x\nrickshaw-inn,bad,high,5,y\n`, '--write');
expect('one ERROR row blocks --write for the whole file', r.status === 1 && !('quality_class' in rec('ace-hotel-kyoto')));

r = run('hotel_id,quality_class,reason\nace-hotel-kyoto,prime,Design hotel with lounge and large rooms\n', '--write', '--source', 'human');
expect('human source needs only id, class and reason', r.status === 0 && rec('ace-hotel-kyoto').quality_class === 'prime' && rec('ace-hotel-kyoto').quality_class_source === 'human', r.stdout + r.stderr);

// the real input builder: 1047 planner-eligible hotels, no quality_class invented
const outDir = path.join(tmp, 'out');
r = spawnSync('node', [path.join(root, 'scripts/build-quality-audit-input.mjs'), '--out', outDir], { encoding: 'utf8' });
const lines = fs.readFileSync(path.join(outDir, 'quality-audit-input.csv'), 'utf8').trim().split('\n');
expect('input builder: header + one row per planner-eligible hotel', r.status === 0 && lines.length === 1 + Number(/^(\d+) /.exec(r.stdout)?.[1]) && lines[0].startsWith('hotel_id,name_en'), r.stdout + r.stderr);
fs.rmSync(tmp, { recursive: true, force: true });
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
console.log('quality-audit tests passed');
