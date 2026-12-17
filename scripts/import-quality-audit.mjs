#!/usr/bin/env node
// Validates a quality_class audit result (CSV from the DeepSeek photo audit or from a human) and merges it into data/hotels/*.json.
//   node scripts/import-quality-audit.mjs <result.csv> [--write] [--source photo-audit|human] [--overwrite] [--accept-low] [--report report.md]
// Default is a dry run: it checks everything and prints the report, writing nothing. --write changes the hotel records, then run
//   node scripts/build-index.mjs --write && node scripts/validate-data.mjs
// Result columns: hotel_id, quality_class, confidence, photos_seen, reason   (extra columns are ignored)
// Rules: never invents a value. "unknown" or an empty class is allowed and leaves the hotel untouched.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './lib/csv.mjs';
import { check } from './lib/schema-check.mjs';

const root = process.env.HM_DATA_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'); // HM_DATA_ROOT: tests only
const schema = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/schema/hotel.schema.json'), 'utf8'));
export const QUALITY_CLASSES = schema.properties.quality_class.enum; // single source: the hotel schema
export const RESULT_COLUMNS = ['hotel_id', 'quality_class', 'confidence', 'photos_seen', 'reason'];
const CONFIDENCE = ['high', 'medium', 'low'];

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i > -1 ? args[i + 1] : d; };
const file = args.find((a, i) => !a.startsWith('--') && !['--source', '--report'].includes(args[i - 1]));
const source = opt('--source', 'photo-audit');
if (!file || !['photo-audit', 'human'].includes(source)) {
  console.error('usage: node scripts/import-quality-audit.mjs <result.csv> [--write] [--source photo-audit|human] [--overwrite] [--accept-low] [--report report.md]');
  process.exit(2);
}

const hotelFile = (id) => path.join(root, 'data/hotels', `${id}.json`);
const csv = parseCsv(fs.readFileSync(file, 'utf8'));
const missingCols = (source === 'human' ? ['hotel_id', 'quality_class', 'reason'] : RESULT_COLUMNS).filter((c) => !csv.header.includes(c));
if (missingCols.length) { console.error(`Missing column(s): ${missingCols.join(', ')}. Expected: ${RESULT_COLUMNS.join(', ')}`); process.exit(2); }

const issues = []; // { level, row, id, msg }
const add = (level, r, msg) => issues.push({ level, row: r._row, id: r.hotel_id || '-', msg });
const seen = new Set();
const apply = [], skipped = [];

for (const r of csv.rows) {
  const id = r.hotel_id;
  if (!id) { add('ERROR', r, 'hotel_id is empty'); continue; }
  if (seen.has(id)) { add('ERROR', r, 'duplicate hotel_id in this file (second row ignored)'); continue; }
  seen.add(id);
  if (!fs.existsSync(hotelFile(id))) { add('ERROR', r, 'no hotel record with this id in data/hotels'); continue; }
  const rec = JSON.parse(fs.readFileSync(hotelFile(id), 'utf8'));
  if (rec.planner_eligible === false) { add('ERROR', r, 'hotel is hidden from the planner (planner_eligible=false): not audited'); continue; }
  const cls = (r.quality_class || '').trim().toLowerCase();
  if (cls === '' || cls === 'unknown') { skipped.push(id); add('INFO', r, 'left unknown (no value written)'); continue; }
  if (!QUALITY_CLASSES.includes(cls)) { add('ERROR', r, `quality_class "${r.quality_class}" must be one of ${QUALITY_CLASSES.join(', ')} or unknown`); continue; }
  const conf = (r.confidence || '').trim().toLowerCase();
  const photos = Number(r.photos_seen);
  const reason = (r.reason || '').trim();
  if (source === 'photo-audit') {
    if (!CONFIDENCE.includes(conf)) { add('ERROR', r, `confidence must be ${CONFIDENCE.join(', ')}`); continue; }
    if (!Number.isInteger(photos) || photos < 1) { add('ERROR', r, 'photos_seen must be a whole number >= 1: a class without photos seen is a guess, answer unknown instead'); continue; }
    if (photos < 3) add('WARN', r, `only ${photos} photo(s) seen`);
  }
  if (!reason) { add('ERROR', r, 'reason is required when a class is given'); continue; }
  if (reason.length > 300) { add('ERROR', r, 'reason is longer than 300 characters (one line please)'); continue; }
  if (conf === 'low' && !flag('--accept-low')) { skipped.push(id); add('WARN', r, 'low confidence: held back (use --accept-low to import, or review by hand)'); continue; }
  if (rec.quality_class && rec.quality_class !== cls && !flag('--overwrite')) { add('WARN', r, `already ${rec.quality_class}, file says ${cls}: kept the old value (use --overwrite)`); continue; }
  if (rec.quality_class === cls && rec.quality_class_note === reason && rec.quality_class_source === source) { skipped.push(id); add('INFO', r, 'no change'); continue; }
  const merged = { ...rec, quality_class: cls, quality_class_note: reason, quality_class_source: source };
  const bad = []; check(schema, merged, '$', bad);
  if (bad.length) { add('ERROR', r, `merged record fails the hotel schema: ${bad[0]}`); continue; }
  apply.push({ id, rec, cls, reason, rowNo: r._row });
}

const errors = issues.filter((i) => i.level === 'ERROR');
const counts = Object.fromEntries(QUALITY_CLASSES.map((c) => [c, apply.filter((a) => a.cls === c).length]));
const lines = [
  `# quality_class import report (${flag('--write') ? 'written' : 'dry run'})`, '',
  `File: ${path.basename(file)}; source: ${source}; rows: ${csv.rows.length}`,
  `Ready to merge: ${apply.length} (${QUALITY_CLASSES.map((c) => `${c} ${counts[c]}`).join(', ')}); unknown/held back/unchanged: ${skipped.length}; errors: ${errors.length}`, '',
  ...issues.map((i) => `- ${i.level} row ${i.row} ${i.id}: ${i.msg}`),
];
const report = lines.join('\n') + '\n';
if (opt('--report')) fs.writeFileSync(opt('--report'), report);
console.log(report.length > 6000 ? lines.slice(0, 40).join('\n') + `\n... (${issues.length} issue lines, see --report)\n` : report);

if (flag('--write')) {
  if (errors.length) { console.error('Nothing written: fix the ERROR rows first (rows without errors are valid, rerun after fixing).'); process.exit(1); }
  for (const a of apply) {
    const rec = { ...a.rec, quality_class: a.cls, quality_class_note: a.reason, quality_class_source: source };
    fs.writeFileSync(hotelFile(a.id), `${JSON.stringify(rec, null, 2)}\n`);
  }
  console.log(`Merged ${apply.length} hotel(s). Next: node scripts/build-index.mjs --write && node scripts/validate-data.mjs`);
} else if (errors.length) process.exit(1);
