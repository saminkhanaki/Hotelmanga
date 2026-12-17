#!/usr/bin/env node
// Fills base_score (D, C, A, R, F, total) for hotel records that have none, with the rules of scripts/lib/hotel-rules.json
// (Samin 2026-12-05; design: hotel-base-score). Same method as the project's m4e-score script.
//   node scripts/score-hotels.mjs            report only
//   node scripts/score-hotels.mjs --write    write base_score into hotels that lack it (never changes an existing base_score)
// R is 0 and rating_missing while a hotel has no guest_rating (rule of 2026-12-05); F is 0 until written evidence exists.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES, limitRoadKm, roadKm, weightsFor, dFraction, rawPoint, cScore, rScore, confFactor } from './lib/hotel-rules.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const WRITE = process.argv.includes('--write');
const TODAY = (process.argv.find((a) => a.startsWith('--today=')) || '').slice(8) || new Date().toISOString().slice(0, 10);
const rd = (d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.json')).map((f) => ({ file: path.join(root, d, f), rec: JSON.parse(fs.readFileSync(path.join(root, d, f), 'utf8')) }));
const hotels = rd('data/hotels'), locs = rd('data/locations').map((x) => x.rec);
const anime = Object.fromEntries(rd('data/anime').map((x) => [x.rec.id, x.rec]));
const clusters = JSON.parse(fs.readFileSync(path.join(root, 'data/index.json'), 'utf8')).clusters;
const { A: AR } = RULES;
const km = (a, b) => { const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r; const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };

function locStyle(l) { const it = l.interests || []; if (it.includes('otaku-shopping') || it.includes('manga-culture') || it.includes('nightlife')) return 'urban-otaku'; if (['shrine', 'temple', 'onsen'].includes(l.place_type) || it.includes('traditional-culture') || it.includes('onsen')) return 'traditional'; if (l.place_type === 'nature' || it.includes('nature')) return 'nature'; return 'modern'; }
function locWeight(l) { if (l.anime_ids?.length) { const best = Math.max(...l.anime_ids.map((id) => (anime[id] ? (anime[id].popularity_tier + anime[id].pilgrimage_value) / 6 : 0.5))); return 0.5 + 0.5 * best; } const it = l.interests || []; return it.includes('otaku-shopping') || it.includes('manga-culture') ? 1.0 : 0.5; }
const LODGING_TARGETS = new Set(['spirited-away-sekizenkan', 'spirited-away-genroku-ryokan-aburaya', 'notoya-ryokan-ginzan', 'yasudaya-inn', 'shibuya-excel-hotel-tokyu']);
const targets = locs.filter((l) => typeof l.lat === 'number').map((l) => ({ id: l.id, lat: l.lat, lng: l.lng, style: locStyle(l), w: locWeight(l), lodging: LODGING_TARGETS.has(l.id) && l.free_entry === false }));
function hotelStyle(h) { const c = h.categories || [], n = `${h.name_en} ${h.name_jp || ''}`; if (c.some((x) => ['capsule-cyberpunk', 'manga-kissa', 'manga-sleepover', 'character-themed'].includes(x))) return 'urban'; if (c.includes('ryokan') || /旅館|旅籠|民宿|宿坊|料理宿|ryokan|minshuku/i.test(n)) return 'ryokan'; if (/温泉|onsen|hot spring|spa|resort|リゾート|湯/i.test(n) && !/Dormy|ドーミー|Super Hotel|スーパーホテル/i.test(n)) return 'onsen-resort'; return 'standard'; }
const MATCH = { traditional: { ryokan: 1, 'onsen-resort': 0.75, standard: 0.4, urban: 0.2 }, 'urban-otaku': { ryokan: 0.3, 'onsen-resort': 0.4, standard: 0.6, urban: 1 }, nature: { ryokan: 0.9, 'onsen-resort': 1, standard: 0.5, urban: 0.2 }, modern: { ryokan: 0.4, 'onsen-resort': 0.5, standard: 1, urban: 0.9 } };

const hs = hotels.map((x) => ({ ...x, h: x.rec, style: hotelStyle(x.rec), dist: new Map() }));
const dmin = new Map();
for (const t of targets) for (const x of hs) { const d = km(x.h, t) * 1000; x.dist.set(t.id, d); if ((t.lodging ? d <= AR.lodging_self_m : true) && (!dmin.has(t.id) || d < dmin.get(t.id))) dmin.set(t.id, d); }

let done = 0, kept = 0; const totals = [];
for (const x of hs) {
  if (x.h.base_score) { kept++; continue; }
  let home = null;
  for (const c of clusters) { const d = km(x.h, c.centre), lim = limitRoadKm(c.area === 'urban' ? 0 : 70), rk = roadKm(d, lim); if (!home || rk < home.rk) home = { c, d, rk, lim }; }
  let craw = 0; const list = [];
  for (const t of targets) {
    const d = x.dist.get(t.id); if (t.lodging && d > AR.lodging_self_m) continue;
    craw += rawPoint(d, home.lim);
    if (d > AR.far_km * 1000) continue;
    list.push({ t, d, s: Math.min(1, (dmin.get(t.id) + AR.soft_m) / (d + AR.soft_m)) * (d > AR.full_cap_m ? 0.5 : 1) });
  }
  list.sort((a, b) => b.s * b.t.w - a.s * a.t.w);
  const top = list.slice(0, 3), wsum = top.reduce((a, e) => a + e.t.w, 0);
  const Afrac = wsum ? top.reduce((a, e) => a + MATCH[e.t.style][x.style] * e.t.w, 0) / wsum : 0;
  const WH = weightsFor(x.h), gr = x.h.guest_rating;
  const D = WH.D * dFraction(home.d, home.lim), C = cScore(craw, WH), A = WH.A * Afrac, R = rScore(gr || null, WH), F = 0;
  const r1 = (v) => +v.toFixed(1);
  const bs = { D: r1(D), C: r1(C), A: r1(A), F, R: r1(R), total: r1(D + C + A + R + F), computed_on: TODAY };
  totals.push(bs.total); done++;
  if (WRITE) { x.rec = { ...x.h, base_score: bs }; fs.writeFileSync(x.file, JSON.stringify(x.rec, null, 2) + '\n'); }
}
totals.sort((a, b) => a - b);
console.log(`hotels: ${hs.length} | already had base_score (kept): ${kept} | scored now: ${done}${WRITE ? ' (written)' : ' (dry run)'}`);
if (totals.length) console.log(`new totals: min ${totals[0]}, median ${totals[totals.length >> 1]}, max ${totals.at(-1)}`);
