#!/usr/bin/env node
// Checks data/travel-matrix.json against data/schema/travel-matrix.schema.json and the module rules.
// No dependencies (Node 18+). Usage: node scripts/check-travel-matrix.mjs [dataDir]
// The matrix feeds the planner's long legs (module 4-m1): every figure must be approximate, sourced and reachable.
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] || "data");
const errors = [];
const warnings = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);

// Minimal JSON Schema subset, same idea as scripts/validate-data.mjs:
// type, const, enum, required, properties, additionalProperties:false, items,
// minItems, maxItems, uniqueItems, minLength, pattern, minimum, maximum.
function check(schema, value, path, out) {
  if (schema.const !== undefined && value !== schema.const) out.push(`${path}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) out.push(`${path}: must be one of ${schema.enum.join('|')} (got ${JSON.stringify(value)})`);
  if (schema.type) {
    const types = [].concat(schema.type);
    const t = value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;
    if (!types.some((x) => x === t || (x === 'number' && t === 'integer'))) { out.push(`${path}: expected ${types.join('|')}, got ${t}`); return; }
  }
  if (typeof value === 'string') {
    if (schema.minLength && value.length < schema.minLength) out.push(`${path}: too short`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) out.push(`${path}: "${value}" does not match ${schema.pattern}`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) out.push(`${path}: below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) out.push(`${path}: above ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) out.push(`${path}: needs at least ${schema.minItems} item(s)`);
    if (schema.maxItems && value.length > schema.maxItems) out.push(`${path}: more than ${schema.maxItems} item(s)`);
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) out.push(`${path}: duplicate items`);
    if (schema.items) value.forEach((v, i) => check(schema.items, v, `${path}[${i}]`, out));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const k of schema.required || []) if (!(k in value)) out.push(`${path}.${k}: required field missing`);
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) check(props[k], v, `${path}.${k}`, out);
      else if (schema.additionalProperties === false) out.push(`${path}.${k}: unknown field`);
    }
  }
}

const file = join(root, "travel-matrix.json");
const schemaFile = join(root, "schema", "travel-matrix.schema.json");
const indexFile = join(root, "index.json");
for (const f of [file, schemaFile, indexFile]) if (!existsSync(f)) { console.error(`missing file: ${f}`); process.exit(1); }

const m = JSON.parse(readFileSync(file, "utf8"));
const out = [];
check(JSON.parse(readFileSync(schemaFile, "utf8")), m, "$", out);
out.forEach((msg) => err("travel-matrix.json", msg));

const inJapan = (lat, lng) => lat >= 24 && lat <= 46 && lng >= 122.5 && lng <= 146.5;
const hubs = new Map((m.hubs || []).map((h) => [h.id, h]));
for (const h of m.hubs || []) {
  if (!inJapan(h.lat, h.lng)) err(`hub ${h.id}`, `coordinate (${h.lat}, ${h.lng}) is outside Japan`);
  if (!h.coord_source || !/^https?:\/\/\S+$/.test(h.coord_source.url || "")) err(`hub ${h.id}`, "coordinate needs a source url");
}

// pairs: one entry per unordered pair, from < to, both ends are hubs, every figure sourced
const pairKey = (a, b) => [a, b].sort().join("|");
const pairs = new Map();
for (const p of m.pairs || []) {
  const where = `pair ${p.from}-${p.to}`;
  if (!hubs.has(p.from) || !hubs.has(p.to)) { err(where, "unknown hub id"); continue; }
  if (p.from === p.to) { err(where, "hub linked to itself"); continue; }
  if (p.from > p.to) err(where, "pairs must be stored with from < to (one entry per direction pair)");
  const k = pairKey(p.from, p.to);
  if (pairs.has(k)) err(where, "duplicate pair");
  pairs.set(k, p);
  if (!p.approx) err(where, "every pair must be marked approx");
  const [lo, hi] = p.cost_range_jpy || [];
  if (!(lo >= 0 && hi > lo)) err(where, `cost range must be [low, high] with high > low (got ${JSON.stringify(p.cost_range_jpy)})`);
  if (p.approx_minutes > 600 && !p.fastest_train) warn(where, "over 10 hours of rail and no train note");
  const acc = (p.sources || []).map((s) => s.accessed);
  if (!acc.length) err(where, "no source");
  for (const s of p.sources || []) {
    if (!/^https?:\/\/\S+$/.test(s.url)) err(where, `bad source url ${s.url}`);
    if (s.accessed > m.generated_on) err(where, `source accessed ${s.accessed} after generated_on`);
  }
  if (new Set(acc).size !== 1) warn(where, `sources were read on different days (${[...new Set(acc)].join(", ")})`);
  const age = (Date.parse(m.generated_on) - Date.parse(acc.sort()[0])) / 86400000;
  if (age > 180) err(where, `source is ${Math.round(age)} days old, refresh the matrix`);
  // rough physics check: nothing on Japanese rails covers straight-line distance faster than about 1 km/min
  const a = hubs.get(p.from), b = hubs.get(p.to);
  if (a && b) {
    const km = Math.hypot((a.lng - b.lng) * 91, (a.lat - b.lat) * 111);
    if (p.approx_minutes * 4 < km) err(where, `${p.approx_minutes} min for about ${Math.round(km)} km straight-line is faster than any Japanese train`);
    else if (p.approx_minutes * 4.3 < km) warn(where, `above 260 km/h average over ${Math.round(km)} km, worth a second look`);
    if (km > 20 && p.approx_minutes > km * 6 + 60) warn(where, `slower than about 10 km/h over ${Math.round(km)} km, check the figure`);
  }
}

// the main hubs must form a complete graph: the engine may not have to guess a long leg
const main = (m.hubs || []).filter((h) => h.main).map((h) => h.id).sort();
if (main.length < 12) warn("hubs", `only ${main.length} hub(s) flagged main: the sources give a complete matrix for these, the rest are attached but not mutually priced`);
for (let i = 0; i < main.length; i++)
  for (let j = i + 1; j < main.length; j++)
    if (!pairs.has(main[i] + "|" + main[j])) err(`main hubs ${main[i]}-${main[j]}`, "no pair in the matrix");

// every hub must be reachable somewhere, and every city in the data bank must point at a hub
for (const h of main.concat((m.hubs || []).filter((x) => !x.main).map((x) => x.id)))
  if (![...pairs.values()].some((p) => p.from === h || p.to === h)) warn(`hub ${h}`, "no priced link yet: the engine must fall back to 'about N hours by train, check Navitime' for legs from here");

const index = JSON.parse(readFileSync(indexFile, "utf8"));
const bankCities = (index.filters && index.filters.cities) || [];
const byCity = new Map();
for (const c of m.cities || []) {
  const where = `city ${c.id}`;
  if (byCity.has(c.id)) err(where, "duplicate city entry");
  byCity.set(c.id, c);
  if (!hubs.has(c.hub)) err(where, `hub "${c.hub}" is not in hubs`);
  if (!c.approx) err(where, "every city link must be marked approx");
  if (c.straight_line_km === null) {
    if (!/no coordinates/.test(c.basis || "")) err(where, "a city without coordinates must say so in basis");
    if (c.approx_local_minutes !== null) err(where, "local minutes must be null when the distance is unknown");
  } else {
    if (!(c.straight_line_km >= 0 && c.straight_line_km <= 600)) err(where, `straight_line_km out of range (${c.straight_line_km})`);
    if (c.straight_line_km > 60 && c.approx_local_minutes < 60) err(where, "far from its hub but under an hour of local transfer?");
  }
}
for (const c of bankCities) if (!byCity.has(c.id)) err(`city ${c.id}`, "missing from the matrix (every city in data/index.json needs a hub)");
for (const id of byCity.keys()) if (!bankCities.some((c) => c.id === id)) err(`city ${id}`, "in the matrix but not in data/index.json filters.cities");

const nMain = main.length;
if (errors.length) {
  console.error(`travel-matrix check FAILED: ${errors.length} problem(s)`);
  errors.forEach((e) => console.error(" - " + e));
  if (warnings.length) warnings.forEach((w) => console.error("   warn - " + w));
  process.exit(1);
}
console.log(
  `travel-matrix check passed: ${hubs.size} hub(s) (${nMain} main), ${pairs.size} pair(s), ` +
  `${byCity.size} city link(s) of ${bankCities.length} in the bank, ` +
  `${(m.airports || []).length} airport(s), generated ${m.generated_on}`
);
warnings.forEach((w) => console.log("   warn - " + w));
