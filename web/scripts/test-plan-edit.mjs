// Tests for plan editing (4-m22) with a fake model: no network, no key.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildDataPack, newLedger } from '../../planner/src/index.ts';
import { normalizePlan } from '../functions/_lib/plan-write.js';
import { classifyEdit, editOneDay, estimateRelayout, applyRelayout, undoLastEdit } from '../functions/_lib/plan-edit.js';

const root = new URL('../../', import.meta.url);
const rd = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const idx = rd('data/index.json'); const matrix = rd('data/travel-matrix.json');
idx.hotels = idx.hotels.filter((h) => h.planner_eligible !== false);
const brief = { ...rd('packages/contract/fixtures/briefs/01-two-adults-tokyo.json'), anime_ids: ['love-live-sunshine'], culture_mix: 'equal', travellers: { men: 1, women: 0, child_ages: [], pet: false }, nightly_cap_jpy: 16500, stay_styles: ['capsule-cyberpunk', 'ryokan', 'otaku-districts'], transport: 'mix', pace: 'balanced', side_interests: [] };
const window = { arrive_at: '2027-02-12T13:45', depart_at: '2027-02-26T23:30', arrival_airport: 'HND', departure_airport: 'HND', nights: 14, day1_mode: 'normal', last_day_mode: 'normal', assumed_time: false, short_stay: false };
const live = Object.fromEntries(idx.hotels.map((h, i) => [h.id, i % 7 === 0 ? undefined : 14000 + (i % 5) * 500]));
const pack = buildDataPack({ idx, matrix, brief, window, live });
const region = pack.regions.find((r) => r.places.length >= 2);
const date = (i) => new Date(Date.parse('2027-02-12T00:00:00Z') + i * 86400000).toISOString().slice(0, 10);
const part = (t, p = []) => ({ text: t, place_ids: p });
const days = Array.from({ length: 15 }, (_, i) => ({ day: i + 1, date: date(i), region_id: region.id, theme: `Theme ${i + 1}`, morning: part(`Morning ${i + 1}.`, [region.places[0].id]), afternoon: part(`Afternoon ${i + 1}.`, [region.places[1].id]), evening: part(`Evening ${i + 1}.`) }));
const plan = normalizePlan({ overview: 'Trip.', notes: [], bases: [{ region_id: region.id, nights: 14, style: 'general', hotel_id: null, focus: 'all' }], days });
const calls = [];
const model = (fn) => async (env, args) => { calls.push(args); return { ...(await fn(args)), usage: { in: 100, out: 40 }, model: 'fake' }; };
const quiet = () => {};
const now = '2027-01-10T10:00:00.000Z';

// classify: fixed schema; bad answers become "unclear"
let r = await classifyEdit({}, 'make day 5 lighter', plan, { call: model(() => ({ input: { scope: 'one_day', kind: 'rewrite_day', day: 5, summary: 'Lighter day 5' } })) });
assert.deepEqual([r.scope, r.day], ['one_day', 5]); assert.equal(calls.at(-1).tool.name, 'classify_edit');
r = await classifyEdit({}, 'one more night in Numazu', plan, { call: model(() => ({ input: { scope: 'relayout', kind: 'change_hotel', from_day: 9, summary: 'x' } })) });
assert.deepEqual([r.scope, r.from_day], ['relayout', 9]);
for (const bad of [{ scope: 'one_day', kind: 'rewrite_day', day: 99, summary: 'x' }, { scope: 'banana' }, null]) assert.equal((await classifyEdit({}, 'x', plan, { call: model(() => ({ input: bad })) })).scope, 'unclear');
assert.equal((await classifyEdit({}, 'x', plan, { call: async () => { throw new Error('down'); } })).scope, 'unclear');

// one-day edit: only that day changes, the rest is byte-identical, previous version kept, logged
const lighter = (d) => ({ ...d, theme: 'Lighter day', morning: part('A slow start.'), afternoon: part('Easy walk.', [region.places[0].id]), evening: part('Rest.') });
const fake = model((args) => {
  const sent = JSON.parse(args.user);
  return { input: { days: sent.faulty_days.map(lighter), // would also try to touch another day
    ...(sent.faulty_days.length ? {} : {}) } };
});
const lg = [];
const e1 = await editOneDay({}, plan, pack, { day: 5, text: 'make day 5 lighter', now }, { call: fake, logger: (...a) => lg.push(a.join(' ')) });
assert.equal(e1.edit.status, 'applied'); assert.equal(e1.plan.days[4].theme, 'Lighter day');
for (let i = 0; i < 15; i++) if (i !== 4) assert.equal(JSON.stringify(e1.plan.days[i]), JSON.stringify(plan.days[i]), `day ${i + 1} unchanged`);
assert.equal(JSON.stringify(e1.plan.bases), JSON.stringify(plan.bases));
assert.equal(e1.history.length, 1); assert.equal(e1.history[0].before, plan);
assert.match(lg[0], /plan-edit/);
const sentOne = JSON.parse(calls.at(-1).user); assert.deepEqual(sentOne.faulty_days.map((d) => d.day), [5]);
// a model that rewrites other days is ignored; a model that changes nothing makes the edit fail and the plan stays
const sneaky = model(() => ({ input: { days: [lighter({ ...plan.days[4] }), { ...plan.days[7], theme: 'SNEAKY' }] } }));
const e2 = await editOneDay({}, plan, pack, { day: 5, text: 'x', now }, { call: sneaky, logger: quiet });
assert.equal(e2.plan.days[7].theme, 'Theme 8');
const nothing = await editOneDay({}, plan, pack, { day: 5, text: 'x', now }, { call: model(() => ({ input: { days: [] } })), logger: quiet });
assert.equal(nothing.edit.status, 'failed'); assert.equal(nothing.plan, plan); assert.equal(nothing.history.length, 0);
// one-day edit charges day_edit when a ledger is given, and not when it fails
const ledger0 = newLedger('a', 'guest', '2027-01-10', now);
const paid = await editOneDay({}, plan, pack, { day: 5, text: 'x', now }, { call: fake, ledger: ledger0, logger: quiet });
assert.equal(paid.ledger.balance_daily, ledger0.balance_daily - 5);
const free = await editOneDay({}, plan, pack, { day: 5, text: 'x', now }, { call: model(() => ({ input: { days: [] } })), ledger: ledger0, logger: quiet });
assert.equal(free.ledger, ledger0);
// undo brings the old version back
const u = undoLastEdit(e1.history);
assert.equal(u.plan, plan); assert.equal(u.history.length, 0); assert.equal(u.undone.status, 'undone'); assert.equal(undoLastEdit([]), null);

// re-layout: estimate first, nothing runs or is charged without the approved estimate
const est = estimateRelayout(ledger0, plan, { fromDay: 9, kind: 'change_hotel' });
assert.equal(est.affected_days, 7); assert.equal(est.estimate.credits, 6 * 7); assert.equal(est.needs_confirmation, true);
assert.equal(estimateRelayout(ledger0, plan, { fromDay: 9, kind: 'change_dates' }).estimate.credits, 7 * 7);
const callsBefore = calls.length;
const relayFake = model((args) => { const s = JSON.parse(args.user); return { input: { days: s.faulty_days.map((d) => ({ ...d, theme: `New ${d.day}` })), bases: [{ region_id: region.id, nights: 14, style: 'general', hotel_id: null, focus: 'changed' }] } }; });
await assert.rejects(() => applyRelayout({}, plan, pack, { fromDay: 9, text: 'one more night', ledger: ledger0, approvedCredits: null, now }, { call: relayFake, logger: quiet }), /not approved/);
await assert.rejects(() => applyRelayout({}, plan, pack, { fromDay: 9, text: 'x', ledger: ledger0, approvedCredits: 10, now }, { call: relayFake, logger: quiet }), /not approved/);
assert.equal(calls.length, callsBefore, 'no model call without approval');
const rl = await applyRelayout({}, plan, pack, { fromDay: 9, text: 'one more night in Numazu', ledger: ledger0, approvedCredits: est.estimate.credits, now }, { call: relayFake, logger: quiet });
assert.equal(rl.edit.status, 'applied');
for (let i = 0; i < 8; i++) assert.equal(JSON.stringify(rl.plan.days[i]), JSON.stringify(plan.days[i]), `earlier day ${i + 1} unchanged`);
assert.equal(rl.plan.days[8].theme, 'New 9'); assert.equal(rl.plan.days[14].theme, 'New 15');
assert.equal(rl.plan.bases[0].focus, 'changed');
assert.equal(rl.ledger.balance_daily, ledger0.balance_daily - est.estimate.credits, 'the shown estimate was charged');
assert.equal(rl.history.length, 1);
// failed re-layout charges nothing
const bad = await applyRelayout({}, plan, pack, { fromDay: 9, text: 'x', ledger: ledger0, approvedCredits: est.estimate.credits, now }, { call: model(() => ({ input: { days: [] } })), logger: quiet });
assert.equal(bad.edit.status, 'failed'); assert.equal(bad.ledger, ledger0); assert.equal(bad.plan, plan);
// not enough credits
const poor = { ...ledger0, balance_daily: 10, balance_packs: 0 };
await assert.rejects(() => applyRelayout({}, plan, pack, { fromDay: 9, text: 'x', ledger: poor, approvedCredits: est.estimate.credits, now }, { call: relayFake, logger: quiet }), /need/);
console.log('plan edit: all checks passed');
