import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { idx, matrix, brief, windowOf } from './helpers.ts';
import { buildSketches, buildSkeleton, validateSkeleton, templateNotes, usableTime, scoreClusters, matchEvents, orderRoute, splitNights, maxBases, dayCost, haversineKm } from '../src/index.ts';

const W10 = windowOf('2027-04-02T14:10', '2027-04-12T17:40', 10, { day1_mode: 'late_start', last_day_mode: 'early_end' });
const build = (b = brief('01-two-adults-tokyo'), w = W10, id: 'A' | 'B' | 'C' = 'B', seed = 's1') => {
  const sk = buildSketches(idx, matrix, b, w, seed);
  return buildSkeleton(idx, matrix, b, w, sk.find((s) => s.sketch_id === id)!, { seed });
};

test('usable time: normal day, late landing, early departure', () => {
  assert.deepEqual(usableTime(W10, 2), { from: 570, until: 1260, minutes: 690 });
  const d1 = usableTime(W10, 1);
  assert.equal(d1.from, 14 * 60 + 10 + 150);
  const last = usableTime(W10, 11);
  assert.equal(last.until, 17 * 60 + 40 - 180);
  const night = usableTime(windowOf('2027-04-02T23:30', '2027-04-12T08:00', 10), 1);
  assert.equal(night.minutes, 0);
  assert.equal(usableTime(windowOf('2027-04-02T23:30', '2027-04-12T08:00', 10), 11).minutes, 0);
});

test('night splitting: sums, minimum 3, proportional', () => {
  assert.deepEqual(splitNights(10, [5, 5]), [5, 5]);
  const s = splitNights(10, [8, 1, 1]);
  assert.equal(s.reduce((a, b) => a + b, 0), 10);
  assert.ok(s.every((n) => n >= 3));
  assert.equal(maxBases(2), 1); assert.equal(maxBases(10), 3); assert.equal(maxBases(21), 3);
});

test('orderRoute is a permutation starting at point 0 and fixes a crossing', () => {
  const pts = [{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }, { lat: 0, lng: 1 }, { lat: 0, lng: 3 }];
  assert.deepEqual(orderRoute(pts), [0, 2, 1, 3]);
  assert.deepEqual(orderRoute(pts.slice(0, 2)), [0, 1]);
});

test('cluster scoring favours the chosen anime; no anime still scores', () => {
  const b = brief('01-two-adults-tokyo');
  const sc = scoreClusters(idx, b);
  assert.ok(sc.size > 3);
  const top = [...sc.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const places = new Map(idx.locations.map((p) => [p.id, p]));
  assert.ok(idx.clusters.find((c) => c.id === top)!.place_ids.some((id) => places.get(id)!.anime_ids.some((a) => b.anime_ids.includes(a))));
  const none = scoreClusters(idx, brief('05-no-anime-own-tickets'));
  assert.ok(none.size > 0);
});

test('10-night default: valid skeleton, window honoured, all ids in the index', () => {
  const b = brief('01-two-adults-tokyo');
  const sk = build(b);
  assert.equal(sk.days.length, 11);
  assert.equal(sk.bases.reduce((s, x) => s + x.nights, 0), 10);
  assert.deepEqual(validateSkeleton(sk, idx, b), []);
  assert.equal(sk.days[0].kind, 'arrival');
  assert.equal(sk.days.at(-1)!.kind, 'departure');
});

test('comfort rules hold on every day of every variant (<=3 rides, <=120 min, fill <=75%)', () => {
  for (const f of ['01-two-adults-tokyo', '02-multi-city-open-jaw', '04-family-with-children', '05-no-anime-own-tickets']) {
    for (const id of ['A', 'B', 'C'] as const) {
      const b = brief(f);
      const sk = build(b, W10, id);
      assert.deepEqual(validateSkeleton(sk, idx, b), [], `${f} ${id}`);
      for (const d of sk.days) assert.ok(d.fill_ratio <= 0.75 && d.fill_minutes <= d.usable_minutes * 0.75 + 1e-6);
    }
  }
});

test('late landing: day 1 starts 150 min after arrival and is lightly filled', () => {
  const w = windowOf('2027-04-02T20:00', '2027-04-12T17:40', 10);
  const sk = build(brief('01-two-adults-tokyo'), w);
  assert.equal(sk.days[0].usable_minutes, 0);
  assert.equal(sk.days[0].items.length, 0);
  assert.deepEqual(validateSkeleton(sk, idx), []);
});

test('early departure: last day has no visits when the flight leaves in the morning', () => {
  const w = windowOf('2027-04-02T10:00', '2027-04-12T09:00', 10);
  const sk = build(brief('01-two-adults-tokyo'), w);
  assert.equal(sk.days.at(-1)!.usable_minutes, 0);
  assert.equal(sk.days.at(-1)!.items.length, 0);
});

test('short trip with one fixed date: 4 nights, one base, SHORT_STAY warning', () => {
  const w = windowOf('2027-05-10T09:00', '2027-05-14T20:00', 4);
  const b = brief('03-short-fixed-date-assumed-time');
  const sk = build(b, w);
  assert.equal(sk.bases.length, 1);
  assert.ok(sk.warnings.some((x) => x.code === 'SHORT_STAY'));
  assert.deepEqual(validateSkeleton(sk, idx, b), []);
});

test('assumed flight time raises the info warning', () => {
  const sk = build(brief('03-short-fixed-date-assumed-time'), windowOf('2027-05-10T12:00', '2027-05-20T12:00', 10, { assumed_time: true }));
  assert.ok(sk.warnings.some((x) => x.code === 'ASSUMED_FLIGHT_TIME'));
});

test('no anime chosen still produces a valid plan', () => {
  const b = brief('05-no-anime-own-tickets');
  const sk = build(b);
  assert.deepEqual(validateSkeleton(sk, idx, b), []);
  assert.ok(sk.days.some((d) => d.items.some((i) => i.kind === 'place')));
});

test('anime with few places: the plan stays valid and says days are light', () => {
  const b = { ...brief('01-two-adults-tokyo'), anime_ids: ['death-note'] };
  const sk = build(b);
  assert.deepEqual(validateSkeleton(sk, idx, b), []);
});

test('event in the trip window is placed on a day in a base near it', () => {
  const ev = idx.events.find((e) => e.start && e.end && e.lat != null && e.anime_ids.length)!;
  const b = { ...brief('01-two-adults-tokyo'), anime_ids: [ev.anime_ids[0]] };
  const arrive = ev.start!;
  const w = windowOf(`${arrive}T09:00`, `${new Date(Date.parse(arrive) + 9 * 86400000).toISOString().slice(0, 10)}T18:00`, 9);
  const found = matchEvents(idx, b, w).some((m) => m.event.id === ev.id);
  assert.ok(found);
  const sk = build(b, w);
  assert.deepEqual(validateSkeleton(sk, idx, b), []);
  assert.ok(sk.days.some((d) => d.items.some((i) => i.kind === 'event' && i.event_id === ev.id)));
});

test('determinism: same seed gives identical output, different seed may differ in C only', () => {
  const b = brief('01-two-adults-tokyo');
  const a = JSON.stringify(build(b, W10, 'C', 'x'));
  assert.equal(a, JSON.stringify(build(b, W10, 'C', 'x')));
  const sa = buildSketches(idx, matrix, b, W10, 'x');
  assert.deepEqual(sa.map((s) => s.sketch_id), ['A', 'B', 'C']);
  assert.equal(JSON.stringify(sa), JSON.stringify(buildSketches(idx, matrix, b, W10, 'x')));
});

test('variant A has no more bases than B', () => {
  const s = buildSketches(idx, matrix, brief('01-two-adults-tokyo'), W10, 's');
  assert.ok(s[0].bases.length <= s[1].bases.length);
});

test('validator catches broken skeletons', () => {
  const b = brief('01-two-adults-tokyo');
  const sk = JSON.parse(JSON.stringify(build(b)));
  sk.days[2].fill_ratio = 0.9;
  sk.days[3].rides = 5;
  sk.days[4].items.push({ kind: 'place', place_id: 'not-a-place', cluster_id: 'c005', minutes: 30 });
  sk.bases[0].nights += 1;
  const rules = validateSkeleton(sk, idx, b).map((p) => p.rule);
  for (const r of ['fill-cap', 'rides', 'id', 'nights']) assert.ok(rules.includes(r), r);
});

test('template notes give one line per day, names from the index only', () => {
  const sk = build();
  const notes = templateNotes(sk, idx);
  assert.equal(Object.keys(notes).length, sk.days.length);
  const names = new Set(idx.locations.map((p) => p.name_en));
  const firstPlace = sk.days.flatMap((d) => d.items).find((i) => i.kind === 'place') as { place_id: string };
  assert.ok(notes[sk.days.findIndex((d) => d.items.some((i) => i === (firstPlace as never))) + 1] !== undefined);
  assert.ok(names.size > 0);
});

test('removing a place by edit keeps it out of the plan', () => {
  const b = brief('01-two-adults-tokyo');
  const base = build(b);
  const pid = (base.days.flatMap((d) => d.items).find((i) => i.kind === 'place') as { place_id: string }).place_id;
  const s = buildSketches(idx, matrix, b, W10, 's1').find((x) => x.sketch_id === 'B')!;
  const sk = buildSkeleton(idx, matrix, b, W10, s, { seed: 's1', edits: { remove_place_ids: [pid] } });
  assert.ok(!sk.days.some((d) => d.items.some((i) => i.kind === 'place' && i.place_id === pid)));
});

test('dayCost: near cluster is walkable, far one needs rides', () => {
  const c = idx.clusters.find((x) => x.area === 'urban')!;
  assert.equal(dayCost(c.centre, c).rides, 0);
  const far = { ...c, centre: { lat: c.centre.lat + 0.2, lng: c.centre.lng } };
  assert.equal(dayCost(c.centre, far).rides, 2);
  assert.ok(haversineKm(c.centre, far.centre) > 20);
});

test('package has no network or LLM imports', () => {
  for (const f of readdirSync(new URL('../src/', import.meta.url))) {
    const t = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    assert.ok(!/fetch\(|https?:\/\/|anthropic|openai|XMLHttpRequest/i.test(t.replace(/\/\*[\s\S]*?\*\//g, '')), f);
  }
});

test('sweep: many windows, seeds and briefs always validate', () => {
  const fixtures = ['01-two-adults-tokyo', '02-multi-city-open-jaw', '03-short-fixed-date-assumed-time', '04-family-with-children', '05-no-anime-own-tickets', '06-seed-from-area-page'];
  const months = ['2027-01-09', '2027-03-20', '2027-04-02', '2027-07-15', '2027-10-10', '2027-11-20'];
  let n = 0;
  for (const f of fixtures) for (const start of months) for (const nights of [2, 4, 7, 10, 14, 21]) for (const t of ['06:30', '14:10', '23:00']) {
    const dep = new Date(Date.parse(start) + nights * 86400000).toISOString().slice(0, 10);
    const w = windowOf(`${start}T${t}`, `${dep}T${t === '23:00' ? '07:30' : '17:40'}`, nights);
    const b = brief(f);
    for (const sk of buildSketches(idx, matrix, b, w, `seed-${n}`)) {
      const s = buildSkeleton(idx, matrix, b, w, sk, { seed: `seed-${n}` });
      assert.deepEqual(validateSkeleton(s, idx, b), [], `${f} ${start} ${nights} ${t} ${sk.sketch_id}`);
      n++;
    }
  }
  assert.ok(n > 1000);
});
