// Prices every bank hotel of one area on the Agoda id route and says why each one has or has no price. Usage: node probe-region-prices.mjs <.env> <city-regex> <checkin> <nights>
import { readFileSync } from 'node:fs';
import agoda from '../functions/_lib/providers/agoda.js';
import { readEnv } from './sky-store.mjs';
const [envPath, re, checkin, nights = '3'] = process.argv.slice(2);
const env = readEnv(envPath);
const idx = JSON.parse(readFileSync(new URL('../../data/index.json', import.meta.url), 'utf8'));
const hs = idx.hotels.filter((h) => new RegExp(re, 'i').test(`${h.city} ${h.prefecture}`));
const co = new Date(Date.parse(checkin) + nights * 86400000).toISOString().slice(0, 10);
const withId = hs.filter((h) => h.agoda_hotel_id);
const res = {};
for (let i = 0; i < withId.length; i += 12) Object.assign(res, (await agoda.run(env, { hotels: withId.slice(i, i + 12), checkin, checkout: co, adults: 1, children: 0, currency: 'JPY' })).prices);
for (const h of hs) console.log(h.id.padEnd(46), h.city.padEnd(10), h.planner_eligible === false ? 'HIDDEN ' : '       ', !h.agoda_hotel_id ? 'no-agoda-id' : res[h.id]?.available ? `JPY ${Math.round(res[h.id].per_night)}` : res[h.id] ? 'sold-out' : 'unknown');
