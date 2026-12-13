#!/usr/bin/env node
// Checks the planner v2 contract (module 4-m0): every fixture validates against
// packages/contract/schemas/contract.schema.json, fixtures are consistent with data/index.json and with the
// hard rules (75% fill, rides, nights, credit arithmetic), error codes match everywhere, the OpenAPI file lists
// every endpoint and error code. No dependencies (Node 18+). Usage: node scripts/validate-contract.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = path.join(root, 'packages/contract');
const errors = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

const schema = readJson(path.join(pkg, 'schemas/contract.schema.json'));

// ---- JSON Schema subset with $ref ----------------------------------------------------------------------------
function typeOf(v) { return v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v; }
function validate(s, v, p, out) {
  if (s.$ref) { const name = s.$ref.replace('#/$defs/', ''); if (!schema.$defs[name]) { out.push(`${p}: unknown $ref ${s.$ref}`); return; } return validate(schema.$defs[name], v, p, out); }
  if (s.oneOf) {
    const hits = s.oneOf.filter((o) => { const t = []; validate(o, v, p, t); return t.length === 0; });
    if (hits.length !== 1) out.push(`${p}: must match exactly one of ${s.oneOf.length} alternatives (matched ${hits.length})`);
    return;
  }
  if (s.not) { const t = []; validate(s.not, v, p, t); if (t.length === 0) out.push(`${p}: matches a forbidden pattern`); }
  if (s.const !== undefined && v !== s.const) out.push(`${p}: must be ${JSON.stringify(s.const)}`);
  if (s.enum && !s.enum.includes(v)) out.push(`${p}: must be one of ${s.enum.join('|')} (got ${JSON.stringify(v)})`);
  if (s.type) {
    const types = [].concat(s.type), t = typeOf(v);
    if (!types.some((x) => x === t || (x === 'number' && t === 'integer'))) { out.push(`${p}: expected ${types.join('|')}, got ${t}`); return; }
  }
  if (typeof v === 'string') {
    if (s.minLength !== undefined && v.length < s.minLength) out.push(`${p}: too short`);
    if (s.maxLength !== undefined && v.length > s.maxLength) out.push(`${p}: too long (${v.length} > ${s.maxLength})`);
    if (s.pattern && !new RegExp(s.pattern).test(v)) out.push(`${p}: "${v}" does not match ${s.pattern}`);
  }
  if (typeof v === 'number') {
    if (s.minimum !== undefined && v < s.minimum) out.push(`${p}: ${v} below ${s.minimum}`);
    if (s.maximum !== undefined && v > s.maximum) out.push(`${p}: ${v} above ${s.maximum}`);
  }
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) out.push(`${p}: needs at least ${s.minItems} item(s)`);
    if (s.maxItems !== undefined && v.length > s.maxItems) out.push(`${p}: at most ${s.maxItems} item(s)`);
    if (s.uniqueItems && new Set(v.map((x) => JSON.stringify(x))).size !== v.length) out.push(`${p}: duplicate items`);
    if (s.items) v.forEach((x, i) => validate(s.items, x, `${p}[${i}]`, out));
  } else if (v && typeof v === 'object') {
    for (const k of s.required || []) if (!(k in v)) out.push(`${p}.${k}: required field missing`);
    const props = s.properties || {};
    for (const [k, x] of Object.entries(v)) {
      if (props[k]) validate(props[k], x, `${p}.${k}`, out);
      else if (s.additionalProperties === false) out.push(`${p}.${k}: unknown field`);
      else if (s.additionalProperties && typeof s.additionalProperties === 'object') validate(s.additionalProperties, x, `${p}.${k}`, out);
    }
  }
}

// ---- data bank ids ---------------------------------------------------------------------------------------------
const index = readJson(path.join(root, 'data/index.json'));
const ids = {
  anime: new Set(index.anime.map((x) => x.id)), place: new Set(index.locations.map((x) => x.id)),
  hotel: new Set(index.hotels.map((x) => x.id)), event: new Set(index.events.map((x) => x.id)), cluster: new Set(index.clusters.map((x) => x.id)),
};
const hotelById = new Map(index.hotels.map((h) => [h.id, h]));
const need = (where, kind, id) => { if (!ids[kind].has(id)) err(where, `${kind} id "${id}" is not in data/index.json`); };

// ---- fixture folders -> definitions ----------------------------------------------------------------------------
const folders = {
  briefs: 'Brief', flights: 'FlightSearchResult', 'flight-requests': 'FlightSearchRequest', skeletons: 'Skeleton', 'stay-plans': 'StayPlan',
  'hotel-choices': 'HotelChoice', budget: 'BudgetScopeResult', 'budget-inputs': 'BudgetScopeInput', trips: 'Trip', edits: 'Edit',
  credits: 'CreditLedger', 'credit-estimates': 'CreditEstimate',
};
const fixtureDir = path.join(pkg, 'fixtures');
const loaded = {};
const counts = {};
for (const [dir, def] of Object.entries(folders)) {
  const d = path.join(fixtureDir, dir);
  if (!fs.existsSync(d)) { err(`fixtures/${dir}`, 'folder missing'); continue; }
  for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.json')).sort()) {
    const label = `fixtures/${dir}/${f}`;
    let obj; try { obj = readJson(path.join(d, f)); } catch (e) { err(label, `invalid JSON (${e.message})`); continue; }
    const out = []; validate({ $ref: `#/$defs/${def}` }, obj, '$', out); out.forEach((m) => err(label, m));
    (loaded[dir] ||= []).push([label, obj]); counts[dir] = (counts[dir] || 0) + 1;
  }
}
const minimum = { briefs: 6, flights: 3, skeletons: 3, credits: 2 };
for (const [k, n] of Object.entries(minimum)) if ((counts[k] || 0) < n) err(`fixtures/${k}`, `needs at least ${n} fixtures, has ${counts[k] || 0}`);

// ---- semantic checks -------------------------------------------------------------------------------------------
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
function checkSkeletonLike(label, sk) {
  const w = sk.window, arrDate = w.arrive_at.slice(0, 10), depDate = w.depart_at.slice(0, 10);
  if (daysBetween(arrDate, depDate) !== w.nights) err(label, `window.nights ${w.nights} does not match the dates (${daysBetween(arrDate, depDate)})`);
  if (w.short_stay !== w.nights < 10) err(label, 'window.short_stay must be true exactly when nights < 10');
  if (sk.days.length !== w.nights + 1) err(label, `needs ${w.nights + 1} days, has ${sk.days.length}`);
  const bases = new Map(sk.bases.map((b) => [b.base_id, b]));
  let nightSum = 0;
  sk.bases.forEach((b) => {
    nightSum += b.nights;
    if (daysBetween(b.check_in, b.check_out) !== b.nights) err(label, `base ${b.base_id}: nights do not match dates`);
    b.cluster_ids.forEach((c) => need(label, 'cluster', c));
  });
  if (nightSum !== w.nights) err(label, `bases add up to ${nightSum} nights, window says ${w.nights}`);
  if (sk.bases[0].check_in !== arrDate || sk.bases[sk.bases.length - 1].check_out !== depDate) err(label, 'first check-in and last check-out must equal the flight dates');
  sk.days.forEach((d, i) => {
    const at = `${label} day ${d.day}`;
    if (d.day !== i + 1) err(at, 'day numbers must run 1..n');
    if (d.date !== new Date(Date.parse(arrDate) + i * 86400000).toISOString().slice(0, 10)) err(at, 'date is not consecutive');
    if (!bases.has(d.base_id)) err(at, `unknown base ${d.base_id}`);
    const expectKind = i === 0 ? 'arrival' : i === sk.days.length - 1 ? 'departure' : null;
    if (expectKind && d.kind !== expectKind) err(at, `kind must be ${expectKind}`);
    if (!expectKind && (d.kind === 'arrival' || d.kind === 'departure')) err(at, 'arrival/departure only on first/last day');
    const usable = Math.max(0, mins(d.usable_until) - mins(d.usable_from));
    if (usable !== d.usable_minutes) err(at, `usable_minutes ${d.usable_minutes} != ${usable}`);
    let visits = 0, transit = 0, rides = 0, places = 0;
    for (const it of d.items) {
      if (it.kind === 'place') { need(at, 'place', it.place_id); need(at, 'cluster', it.cluster_id); visits += it.minutes; places++; }
      else if (it.kind === 'event') { need(at, 'event', it.event_id); visits += it.minutes; places++; }
      else { transit += it.approx_min; rides++; }
    }
    d.cluster_ids.forEach((c) => need(at, 'cluster', c));
    if (rides !== d.rides) err(at, `rides ${d.rides} != number of transfer items ${rides}`);
    if (transit !== d.transit_minutes) err(at, `transit_minutes ${d.transit_minutes} != ${transit}`);
    if (d.fill_minutes < visits + transit) err(at, 'fill_minutes is less than visits + transit');
    if (usable > 0 ? Math.abs(d.fill_minutes / usable - d.fill_ratio) > 0.001 : d.fill_ratio !== 0) err(at, 'fill_ratio does not equal fill_minutes / usable_minutes');
    if (d.fill_ratio > 0.75) err(at, `fill_ratio ${d.fill_ratio} is over the 75% cap`);
    if (d.kind === 'standard' && (d.rides > 3 || d.transit_minutes > 120)) err(at, 'standard day breaks the comfort rules (max 3 rides, 120 min transit)');
    if (d.kind === 'relocation' && d.transit_minutes > 300) err(at, 'relocation day over 5 h in transit');
    if (usable === 0 && d.items.length) err(at, 'a day with no usable time must have no items');
  });
  const seen = new Set();
  sk.days.forEach((d) => d.items.forEach((it) => { if (it.kind === 'place') { if (seen.has(it.place_id)) err(label, `place ${it.place_id} appears twice`); seen.add(it.place_id); } }));
  sk.legs.forEach((l) => { if (!bases.has(l.from_base) || !bases.has(l.to_base)) err(label, 'leg points to an unknown base'); });
}
for (const [label, sk] of loaded.skeletons || []) checkSkeletonLike(label, sk);
for (const [label, t] of loaded.trips || []) {
  if (t.skeleton) checkSkeletonLike(`${label} (skeleton)`, t.skeleton);
  if (t.status === 'written' && t.days.length !== (t.skeleton?.days.length ?? -1)) err(label, 'written trip needs one DayPlan per skeleton day');
  if (t.status === 'written' && !t.closing_note) err(label, 'a written trip needs the closing note');
  if (t.status !== 'written' && t.days.length) err(label, 'only a written trip has DayPlans');
  if ((t.status === 'written' || t.status === 'hotels_confirmed') && t.stay_plan?.stays.some((s) => s.status !== 'confirmed')) err(label, `status ${t.status} needs every stay confirmed`);
  t.days.forEach((d) => {
    const at = `${label} day ${d.day}`;
    [...d.suggestions, ...(d.arrival_block ? [...d.arrival_block.dinner, ...(d.arrival_block.bar ? [d.arrival_block.bar] : [])] : [])].forEach((s) => {
      if (s.source === 'bank' && s.label !== 'verified') err(at, 'bank items are labelled verified');
      if (s.source !== 'bank' && s.label !== 'suggestion_not_verified') err(at, 'api/web items must be labelled suggestion_not_verified');
    });
  });
  const stays = t.stay_plan?.stays || [];
  stays.forEach((s) => { if (s.hotel_id) need(label, 'hotel', s.hotel_id); });
  if (t.stay_plan && t.stay_plan.hotel_changes !== Math.max(0, stays.length - 1)) err(label, 'hotel_changes must equal stays - 1');
  if (t.skeleton && stays.length) {
    const sum = stays.reduce((n, s) => n + s.nights, 0);
    if (sum !== t.skeleton.window.nights) err(label, `stay nights add up to ${sum}, flight window says ${t.skeleton.window.nights}`);
  }
  (t.brief.anime_ids || []).forEach((a) => need(label, 'anime', a));
}
for (const [label, b] of loaded.briefs || []) { b.anime_ids.forEach((a) => need(label, 'anime', a)); if (b.seed?.anime_id) need(label, 'anime', b.seed.anime_id); if (b.seed?.cluster_id) need(label, 'cluster', b.seed.cluster_id); }
for (const [label, p] of loaded['stay-plans'] || []) {
  p.stays.forEach((s) => { if (s.hotel_id) need(label, 'hotel', s.hotel_id); if (daysBetween(s.check_in, s.check_out) !== s.nights) err(label, `${s.stay_id}: nights do not match dates`); if (s.status === 'confirmed' && !s.hotel_id) err(label, `${s.stay_id}: confirmed stay needs a hotel`); });
}
for (const [label, h] of loaded['hotel-choices'] || []) {
  if (h.hotel_id) need(label, 'hotel', h.hotel_id);
  if (!h.hotel_id && h.book_ref.kind !== 'area_search') err(label, 'a choice without a hotel must be an area_search');
  if (h.hotel_id && !hotelById.get(h.hotel_id)) err(label, 'hotel missing from the index');
  if (h.fit === 'hidden') err(label, 'hidden hotels are never returned');
}
for (const [label, r] of loaded.flights || []) {
  if (r.offers.length === 0 && !r.no_result_reason) err(label, 'empty result needs no_result_reason');
  r.offers.forEach((o) => {
    for (const lg of [o.outbound, o.inbound]) if (lg.assumed_time && !r.warnings.some((w) => w.code === 'ASSUMED_FLIGHT_TIME')) err(label, `offer ${o.offer_id} assumes a time but the result has no ASSUMED_FLIGHT_TIME warning`);
    if (o.nights < 10 && !r.warnings.some((w) => w.code === 'SHORT_STAY')) err(label, `offer ${o.offer_id} has ${o.nights} nights but no SHORT_STAY warning`);
    if (!r.links[`b-flight-${o.offer_id}`]) err(label, `offer ${o.offer_id} has no server-built link entry`);
  });
}
for (const [label, e] of loaded.edits || []) {
  if ((e.scope === 'relayout') !== e.needs_confirmation) err(label, 're-layouts (and only they) need confirmation');
  if (e.status === 'applied' && (e.to_version === null || e.applied_at === null)) err(label, 'applied edit needs to_version and applied_at');
  if (e.status === 'proposed' && e.credits_charged !== 0) err(label, 'a proposed edit has not charged anything');
}
for (const [label, b] of loaded.budget || []) {
  const ded = b.lines.filter((l) => l.kind === 'deduction').reduce((n, l) => n + l.amount_jpy, 0);
  const total = b.lines.find((l) => l.key === 'total')?.amount_jpy;
  if (total + ded !== b.remainder_jpy) err(label, `total ${total} + deductions ${ded} != remainder ${b.remainder_jpy}`);
  if (Math.round(b.remainder_jpy / b.nights) !== b.per_night_jpy) err(label, 'per_night_jpy != remainder / nights');
}
for (const [label, c] of loaded.credits || []) {
  let d = 0, p = 0; const seen = new Set();
  c.entries.forEach((e, i) => {
    const at = `${label} entry ${e.entry_id}`;
    if (seen.has(e.entry_id)) err(at, 'duplicate entry_id'); seen.add(e.entry_id);
    if (e.kind === 'refill') { d += e.amount; if (e.amount < 0) err(at, 'refill is positive'); }
    else if (e.kind === 'pack_purchase') p += e.amount;
    else if (e.kind === 'charge') {
      if (e.amount !== -(e.from_daily + e.from_packs)) err(at, 'charge amount must equal -(from_daily + from_packs)');
      d -= e.from_daily; p -= e.from_packs;
      if (c.spend_order === 'daily_first' && e.from_packs > 0 && d + e.from_daily - e.from_daily > 0 && (c.entries[i - 1]?.balance_daily_after ?? 0) - e.from_daily > 0) err(at, 'daily-first order violated: packs used while daily balance remained');
    }
    if (Math.abs(d - e.balance_daily_after) > 1e-9 || Math.abs(p - e.balance_packs_after) > 1e-9) err(at, `balances after (${e.balance_daily_after}/${e.balance_packs_after}) do not equal the running total (${d}/${p})`);
    if (e.balance_daily_after > c.daily_cap) err(at, 'daily balance is above the cap (no accumulation)');
  });
  if (d !== c.balance_daily || p !== c.balance_packs) err(label, 'ledger balances do not equal the sum of the entries');
  if (c.daily_cap !== 1.5 * c.plan_unit) err(label, 'daily_cap must be 1.5 x plan_unit');
}

// ---- shared constants ------------------------------------------------------------------------------------------
const K = readJson(path.join(pkg, 'constants.json'));
if (K.max_fill_ratio !== schema.$defs.SkeletonDay.properties.fill_ratio.maximum) err('constants.json', 'max_fill_ratio differs from the SkeletonDay.fill_ratio maximum in the schema');
for (const [label, t] of loaded.trips || []) if (t.closing_note && t.closing_note !== K.closing_note) err(label, 'closing_note differs from constants.json');
if (K.plan_unit_credits * K.daily_credit_cap_plans !== readJson(path.join(root, 'config/credit-costs.json')).daily_cap) err('constants.json', 'daily cap differs from config/credit-costs.json');

// ---- error codes everywhere ------------------------------------------------------------------------------------
const codes = readJson(path.join(pkg, 'error-codes.json')).codes.map((c) => c.code);
const tsCodes = [...fs.readFileSync(path.join(pkg, 'src/errors.ts'), 'utf8').matchAll(/\|\s*'([A-Z_]+)'/g)].map((m) => m[1]);
if (JSON.stringify([...codes].sort()) !== JSON.stringify([...tsCodes].sort())) err('src/errors.ts', 'ErrorCode union differs from error-codes.json');
const apiErrCodes = schema.$defs.ApiError.properties.error.properties.code.enum;
if (JSON.stringify([...codes].sort()) !== JSON.stringify([...apiErrCodes].sort())) err('contract.schema.json', 'ApiError.code enum differs from error-codes.json (rebuild the schema)');
const openapiFile = path.join(root, 'docs/planner-api.openapi.yaml');
if (!fs.existsSync(openapiFile)) err('docs/planner-api.openapi.yaml', 'missing');
else {
  const y = fs.readFileSync(openapiFile, 'utf8');
  for (const c of codes) if (!y.includes(c)) err('docs/planner-api.openapi.yaml', `error code ${c} not listed`);
  for (const p of ['/api/chat', '/api/flights', '/api/budget/scope', '/api/stays', '/api/hotels/propose', '/api/hotels/alternatives', '/api/hotels/confirm', '/api/plan:', '/api/plan/edit', '/api/credits:', '/api/credits/estimate', '/api/trip/{id}'])
    if (!y.includes(p)) err('docs/planner-api.openapi.yaml', `path ${p} missing`);
  for (const m of y.matchAll(/#\/components\/schemas\/([A-Za-z]+)/g)) { /* checked below against the component list */ void m; }
  const comp = new Set([...y.matchAll(/^    ([A-Za-z]+):\s*$/gm)].map((m) => m[1]));
  for (const m of y.matchAll(/#\/components\/schemas\/([A-Za-z]+)/g)) if (!comp.has(m[1])) err('docs/planner-api.openapi.yaml', `$ref to missing component ${m[1]}`);
  for (const m of y.matchAll(/contract\.schema\.json#\/\$defs\/([A-Za-z]+)/g)) if (!schema.$defs[m[1]]) err('docs/planner-api.openapi.yaml', `refers to contract definition ${m[1]} that does not exist`);
}
const costs = readJson(path.join(root, 'config/credit-costs.json'));
const opsInSchema = schema.$defs.CreditOp.enum;
for (const op of opsInSchema) if (!costs.costs[op]) err('config/credit-costs.json', `missing cost for ${op}`);
for (const op of Object.keys(costs.costs)) if (!opsInSchema.includes(op)) err('config/credit-costs.json', `unknown op ${op}`);

const nFix = Object.values(counts).reduce((a, b) => a + b, 0);
if (errors.length) { console.error(`Contract check FAILED: ${errors.length} problem(s)\n`); errors.forEach((e) => console.error(' - ' + e)); process.exit(1); }
console.log(`Contract check passed: ${Object.keys(schema.$defs).length} definitions, ${nFix} fixtures (${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}), ${codes.length} error codes`);
